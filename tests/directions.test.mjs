import assert from 'node:assert/strict';
import test from 'node:test';
import { directions, parseCounts, workspaceRoot, WorkspaceCounts, SpaceDirections, openChanges } from '../mods/project-spaces/directions.js';

const counts = {
  version:1, successfulSources:4, unavailableSources:1, noUpstreamSources:1,
  repositories:[
    {repository:'workspace',path:'.',ahead:0,behind:0},
    {repository:'api',path:'repos/api',ahead:2,behind:1},
    {repository:'web',path:'repos/web',ahead:1,behind:0},
    {repository:'clean',path:'repos/clean',ahead:0,behind:0},
  ],
};

test('clean root, mixed children, incomplete comparisons and hidden names', () => {
  const result = parseCounts(counts, '/desk');
  const {up, down, hint} = directions(result, name => name);
  assert.equal(up, true);
  assert.equal(down, true);
  assert.match(hint, /3 commits to push across 2 repos/);
  assert.match(hint, /1 commit to pull across 1 repo\b/);
  assert.match(hint, /api +↑2 ↓1/);
  assert.match(hint, /web +↑1/);
  assert.doesNotMatch(hint, /clean/);
  assert.match(hint, /1 unavailable/);
  assert.match(hint, /1 without upstream/);
  assert.doesNotMatch(directions(result, () => 'private').hint, /web|api/);
});

test('root is included exactly once; clean, push-only and pull-only arrows', () => {
  const root = {...counts.repositories[0]};
  const show = () => directions(parseCounts({...counts, successfulSources:1, repositories:[root]}, '/desk'), x => x);
  assert.equal(show().up || show().down, false);
  root.ahead = 4;
  assert.match(show().hint,/desk +↑4/);
  assert.equal(show().down, false);
  root.ahead = 0; root.behind = 2;
  assert.equal(show().up, false);
  assert.equal(show().down, true);
  assert.throws(() => parseCounts({...counts, successfulSources:2}, '/desk'));
  assert.throws(() => parseCounts({...counts, repositories:[...counts.repositories.slice(1), root, root], successfulSources:5}, '/desk'));
  assert.throws(() => parseCounts({...counts, repositories:[{...root,ahead:-2}], successfulSources:1}, '/desk'));
});

test('a standalone checkout gets counts only on hover without a workspace breakdown', () => {
  const result = directions({rows:[{name:'api',ahead:1,behind:3}]}, name => name, true);
  assert.deepEqual(result, {up:true,down:true,hint:'1 commit to push\n3 commits to pull'});
});

test('Space folder wins over cwd; otherwise use nearest ancestor, never search siblings', async () => {
  const exists = async path => ['/desk/workspace.json','/other/workspace.json'].includes(path);
  assert.equal(await workspaceRoot('/desk','/other/sub',exists), '/desk');
  assert.equal(await workspaceRoot('/home','/other/sub',exists), '/other');
  assert.equal(await workspaceRoot('/home','/standalone',exists), null);
});

test('shared roots reuse a read and stale answers disappear after leaving', async () => {
  const cache = new WorkspaceCounts();
  let calls = 0, finish;
  const read = async () => { calls++; return new Promise(resolve => {finish=resolve;}); };
  const first = cache.read('/desk', read, 0);
  const second = cache.read('/desk', read, 1);
  assert.equal(calls,1);
  finish(counts);
  assert.deepEqual(await first,await second);
  await cache.read('/desk', read, 1000);
  assert.equal(calls,1);
  cache.prune(new Set());
  await cache.read('/desk', async () => { calls++; return counts; }, 2000);
  assert.equal(calls,2);
});

test('local scans are bounded, skip hidden and remote Spaces and ignore moved results', async () => {
  const d = new SpaceDirections(), pending = [];
  const a = {id:'a', folder:'/desk', tabs:[{id:'t',active:true}]};
  const b = {...a, id:'b', machine:'remote'};
  const cx = {spawn:job => pending.push(job), notify() {}};
  let enabled = false, queries = 0;
  const tick = (now, spaces, changed = []) => d.update(spaces, [], now, new Set(changed), () => enabled, cx,
    async path => path === '/desk/workspace.json', async () => { queries++; return counts; });
  tick(1,[a,b]);
  assert.equal(pending.length,0);
  enabled = true;
  tick(2,[a,b]);
  tick(3,[a,b]);
  assert.equal(pending.length,1);
  await pending.shift()(cx);
  assert.equal(d.visits.has('b'),false);
  assert.equal(d.visits.get('a').data.rows.length,4);
  tick(100,[a],['a']);
  assert.equal(pending.length,0);
  tick(10003,[a]);
  tick(10004,[{...a,folder:'/unrelated'}]);
  await pending.shift()(cx);
  assert.equal(queries,1);
  assert.equal(d.visits.get('a').data,undefined);
  d.clear();
  assert.equal(d.visits.size,0);
});

test('a failed collector cannot turn the workspace into an apparently clean checkout', async () => {
  const d = new SpaceDirections();
  const space = {id:'a', folder:'/desk', tabs:[{id:'active',active:true}]};
  let task;
  const cx = {spawn:job => {task=job;}, notify() {}};
  const tick = (now,cwd) => d.update([space], [{tab:'active',cwd}], now, new Set(), () => true, cx,
    async path => path === '/desk/workspace.json', async () => { throw new Error('unavailable'); });
  tick(1, '/desk');
  await task(cx);
  const data = d.visits.get('a').data;
  assert.equal(data.failed,true);
  assert.equal(data.unavailable,1);
  tick(5, '/external/child');
  assert.equal(d.visits.get('a').data, data);
});

test('click selects the correct Space before opening Changes; switching away cancels', () => {
  let active = 'old';
  const commands = [], later = [], requests = [];
  const click = () => openChanges('desk', () => active, (...args) => commands.push(args), fn => later.push(fn), r => requests.push(r));
  click();
  assert.deepEqual(commands,[['space.select',{id:'desk'}]]);
  active = 'desk'; later.shift()();
  assert.deepEqual(commands.slice(1),[['layout.select',{stack:'panel-body',child:'changes'}],['layout.show',{id:'panel'}]]);
  active = 'old'; click(); active = 'another'; later.shift()();
  assert.equal(commands.at(-1)[0], 'space.select');
  assert.deepEqual(requests.map(r => r.id), ['desk']);
});
