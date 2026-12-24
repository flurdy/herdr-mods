import assert from 'node:assert/strict';
import test from 'node:test';

import { PullRequests, actions, scope, sendTargets, sent, states } from '../mods/pull-requests/model.js';

const pr = (over = {}) => ({host:'github.com', repo:'acme/api', number:12, title:'Fix', url:'https://github.com/acme/api/pull/12',
  kind:'mine', known:true, draft:false, branch:'fix', ci:'SUCCESS', decision:'APPROVED', approvals:1, requested:0, threads:0,
  mergeable:'MERGEABLE', merge:'CLEAN', behind:0, ...over});
const texts = row => states(row).map(s => s.text);
const commands = row => actions(row).map(a => a.command);

test('a healthy PR shows its state and needs no command', () => {
  assert.deepEqual(texts(pr()), ['CI passed', 'Approved']);
  assert.deepEqual(actions(pr()), []);
});

test('each state offers only its own command', () => {
  assert.deepEqual(commands(pr({threads:2})), ['/review-comments github.com/acme/api#12']);
  assert.deepEqual(commands(pr({decision:'CHANGES_REQUESTED'})), ['/review-comments github.com/acme/api#12']);
  assert.deepEqual(commands(pr({decision:'REVIEW_REQUIRED', approvals:0})), ['/request-review https://github.com/acme/api/pull/12']);
  for (const row of [pr({behind:3}), pr({mergeable:'CONFLICTING'}), pr({behind:null, merge:'BEHIND'})]) {
    assert.deepEqual(commands(row), ['/rebase']);
  }
  assert.deepEqual(commands(pr({threads:1, behind:2, host:'git.example.com'})),
    ['/review-comments git.example.com/acme/api#12', '/rebase']);
});

test('rebase is only copied, with the branch it belongs to', () => {
  const [rebase] = actions(pr({behind:1}));
  assert.equal(rebase.send, false);
  assert.match(rebase.note, /fix/);
  assert.equal(actions(pr({threads:1}))[0].send, true);
});

test('review is not requested again, for drafts or on an unknown count', () => {
  const waiting = {decision:'REVIEW_REQUIRED', approvals:0};
  for (const over of [{requested:2}, {requested:null}, {draft:true}, {approvals:1}]) {
    assert.deepEqual(actions(pr({...waiting, ...over})), []);
  }
});

test('unknown is never shown as zero, green or actionable', () => {
  const unknown = pr({ci:'STRANGE', decision:null, approvals:null, requested:null, threads:null, mergeable:'UNKNOWN', merge:'UNKNOWN', behind:null});
  assert.deepEqual(texts(unknown), ['CI unknown', 'Review unknown', 'Comments unknown', 'Sync unknown']);
  assert.ok(states(unknown).every(s => s.tone !== 'good'));
  assert.deepEqual(actions(unknown), []);
  assert.deepEqual(texts(pr({known:false, threads:3, behind:4})), ['Status unknown']);
  assert.deepEqual(actions(pr({known:false, threads:3, behind:4})), []);
  assert.deepEqual(texts(pr({ci:null})), ['No CI', 'Approved']);
});

test('states read plainly', () => {
  assert.deepEqual(texts(pr({draft:true, ci:'PENDING', decision:'REVIEW_REQUIRED', approvals:0, requested:0, threads:1, behind:1})),
    ['Draft', 'CI running', '1 open thread', '1 behind']);
  assert.deepEqual(texts(pr({ci:'FAILURE', decision:'REVIEW_REQUIRED', approvals:1, threads:4, mergeable:'CONFLICTING', behind:7})),
    ['CI failed', '1 approval, needs more', '4 open threads', 'Conflicts']);
  assert.deepEqual(texts(pr({decision:null, approvals:0, requested:2})), ['CI passed', 'Waiting for 2 reviews']);
  assert.deepEqual(texts(pr({decision:null, approvals:0, requested:0})), ['CI passed', 'No reviewers']);
});

test('review requests offer a review only when current and ready', () => {
  const ask = over => pr({kind:'request', author:'sam', available:true, team:false, ci:'SUCCESS', ...over});
  assert.deepEqual(commands(ask()), ['/review-pr github.com/acme/api#12']);
  assert.deepEqual(commands(ask({draft:true})), []);
  assert.deepEqual(commands(ask({available:false})), []);
  assert.deepEqual(texts(ask({available:false})), ['Status unknown']);
  // This reader cannot tell missing CI from unknown CI.
  assert.deepEqual(texts(ask({ci:null, team:true, again:true})), ['Asked again', 'Team request', 'CI unknown']);
});

test('only the visible PRs block in a local Space is in scope', () => {
  const layout = (over = {}) => ({type:'row', id:'root', children:[{id:'panel', type:'column', hidden:false, children:[
    {id:'panel-body', type:'stack', active:'prs', children:[{id:'prs', type:'block', content:{mod:'pull-requests'}}, {id:'files'}], ...over}]}]});
  const space = {id:'s1', folder:'/work', machine:null};
  assert.equal(scope(layout(), true, space, {cwd:'/work/api'}).cwd, '/work/api');
  assert.equal(scope(layout(), false, space, null), null);
  assert.equal(scope(layout({active:'files'}), true, space, null), null);
  assert.equal(scope(layout(), true, undefined, null), null);
  assert.equal(scope(layout(), true, {...space, machine:'box'}, null).remote, true);
});

test('only idle local agents of this Space can be sent a command', () => {
  const agent = over => ({address:'t1', space:'s1', status:'idle', title:'One', program:{name:'Pi'}, ...over});
  const list = [agent(), agent({address:'t2', status:'done'}), agent({address:'t3', status:'working'}), agent({address:'t4', status:'blocked'}),
    agent({address:'t5', space:'s2'}), agent({address:'box/t6'})];
  assert.deepEqual(sendTargets(list, 's1').map(a => a.address), ['t1']);
  assert.match(sent({code:0}, 'One'), /^Sent to One/);
  for (const code of [9, 10, 3]) assert.match(sent({code}, 'One'), /^Not sent/);
  assert.match(sent(null, 'One'), /^Not confirmed/);
});

const context = (over = {}) => ({key:'a', folder:'/a', cwd:'/a', remote:false, ...over});
function fixture({on = ['/a'], reply = {}} = {}) {
  const calls = [], gates = [];
  const enabled = new Set(on);
  let now = 1000;
  const model = new PullRequests({
    enabled: root => enabled.has(root), now: () => now,
    read: async (action, args) => {
      calls.push(action);
      if (reply[action]) return reply[action](args, gates);
      if (action === 'scope') return {root:args.folder || args.cwd, name:'desk', fixed:Boolean(args.folder), repos:[{host:'github.com', repo:'acme/api'}], problems:[]};
      return {rows:[{key:`${args.root}-${action}`}], problems:[]};
    },
  });
  return {model, calls, enabled, gates, tick: ms => { now += ms; }};
}

test('a workspace that has not opted in makes no GitHub calls', async () => {
  const {model, calls, enabled} = fixture({on:[]});
  await model.sync(context());
  await model.refresh();
  assert.deepEqual(calls, ['scope', 'scope']);
  assert.equal(model.lists, null);
  enabled.add('/a');
  await model.load();
  assert.deepEqual(calls.slice(2), ['mine', 'requests']);
  assert.equal(model.lists.mine.rows[0].key, '/a-mine');
});

test('loads on open and refresh only, reusing a recent result', async () => {
  const {model, calls, tick} = fixture();
  await model.sync(context());
  for (let i = 0; i < 5; i++) { tick(600000); await model.sync(context()); }
  assert.deepEqual(calls, ['scope', 'mine', 'requests']);
  await model.sync(null);
  await model.sync(context());
  assert.deepEqual(calls.splice(0), ['scope', 'mine', 'requests', 'scope', 'mine', 'requests']);
  tick(60000);
  await model.sync(null);
  await model.sync(context());
  assert.deepEqual(calls.splice(0), ['scope']);
  await model.refresh();
  assert.deepEqual(calls, ['scope', 'mine', 'requests']);
});

test('a late scope or list never shows in another Space', async () => {
  const waiting = [];
  const hold = value => new Promise(done => waiting.push(() => done(value)));
  const {model, calls} = fixture({on:['/a','/b'], reply:{
    mine: args => args.root === '/a' ? hold({rows:[{key:'late'}], problems:[]}) : {rows:[{key:'b'}], problems:[]},
  }});
  const first = model.sync(context());
  await new Promise(setImmediate);
  await model.sync(context({key:'b', folder:'/b', cwd:'/b'}));
  waiting.forEach(done => done());
  await first;
  assert.equal(model.visit.scope.root, '/b');
  assert.deepEqual(model.lists.mine.rows, [{key:'b'}]);
  calls.length = 0;

  const slow = [];
  const other = fixture({reply:{scope: () => new Promise(done => slow.push(done))}});
  const opening = other.model.sync(context());
  await other.model.sync(null);
  slow[0]({root:'/a', name:'desk', fixed:true, repos:[{}], problems:[]});
  await opening;
  assert.deepEqual(other.calls, ['scope']);
});

test('a failed refresh keeps the last good list and says so', async () => {
  let fail = false;
  const {model} = fixture({reply:{mine: () => fail ? {error:'GitHub unreachable'} : {rows:[{key:'x'}], problems:['acme/web could not be read']}}});
  await model.sync(context());
  assert.deepEqual(model.lists.mine.problems, ['acme/web could not be read']);
  fail = true;
  await model.refresh();
  assert.equal(model.lists.mine.error, 'GitHub unreachable');
  assert.deepEqual(model.lists.mine.rows, [{key:'x'}]);
  assert.equal(model.lists.mine.at, 1000);
  assert.equal(model.lists.requests.error, undefined);
});

test('remote Spaces and folders without GitHub repositories stop early', async () => {
  const {model, calls} = fixture();
  await model.sync(context({remote:true}));
  assert.deepEqual(calls, []);
  const empty = fixture({reply:{scope: () => ({root:'/a', name:'a', repos:[], problems:[]})}});
  await empty.model.sync(context());
  assert.deepEqual(empty.calls, ['scope']);
});
