import assert from 'node:assert/strict';
import test from 'node:test';
import { Panel, scope, sections } from '../mods/workspace-changes/model.js';

const space = { id: 'A', folder: '/desk', machine: null };
const layout = { id: 'panel', children: [{ id: 'panel-body', active: 'changes' }] };
const here = (cwd = '/api', s = space) => scope(layout, true, s, {cwd});
const repo = name => ({name, root: '/' + name, path: '/desk/repos/' + name});
const clean = {count: 0, files: [], branch: 'main', ahead: 0, behind: 0, common: '/api/.git'};

function load(names = ['api']) {
  const p = new Panel();
  p.sync(here());
  const request = p.next();
  assert.equal(request.action, 'discover');
  p.finish(request, {workspace:true, repos:names.map(repo)});
  return p;
}

test('workspace survives physical sibling focus; hidden, Files and remote spaces issue no queries', () => {
  const p = load(['api', 'web', 'third']);
  const first = p.next(), second = p.next();
  assert.equal(p.next(), undefined);
  p.sync(here('/web'));
  p.finish(first, clean);
  assert.equal(p.repos[0].branch, 'main');
  p.sync(scope({...layout, hidden:true}, true, space, {}));
  p.finish(second, clean);
  assert.equal(p.repos.length, 0);
  assert.equal(p.next(), undefined);
  p.sync(scope({id:'panel', children:[{id:'panel-body', active:'files'}]}, true, space, {}));
  assert.equal(p.next(), undefined);
  p.sync(here('/web', {...space, machine:'server'}));
  assert.equal(p.next(), undefined);
  assert.match(p.message, /local/i);
});

test('A to B to A ignores late scans and refresh clicks coalesce', () => {
  const p = load();
  const old = p.next();
  p.sync(here('/b', {...space,id:'B'}));
  p.sync(here());
  p.sync(here(), true);
  p.sync(here(), true);
  p.finish(old, clean);
  assert.deepEqual(p.repos, []);
  assert.equal(p.next().action, 'discover');
  assert.equal(p.next(), undefined);
});

test('non-workspace follows the focused repo; alternate worktrees appear once per physical checkout', () => {
  const p = new Panel();
  p.sync(here());
  p.finish(p.next(), {workspace:false, repos:[repo('api')]});
  p.sync(here('/web'));
  assert.equal(p.next().args.cwd, '/web');
  const q = load(['api','web']);
  q.finish(q.next(), clean);
  q.finish(q.next(), clean);
  q.toggleTrees();
  const trees = q.next();
  assert.equal(trees.action, 'worktrees');
  assert.equal(q.next(), undefined);
  q.finish(trees, {repos:[repo('api'),repo('web'),repo('extra')]});
  assert.equal(q.next().args.repo.root, '/extra');
  assert.equal(q.next(), undefined);
});

test('late previews are scoped to the checkout, stage and selection; ahead details are lazy', () => {
  const p = load(['api','web']);
  const file = {path:'README.md', group:'Staged'};
  for (let i=0;i<2;i++) p.finish(p.next(), {...clean, count:1, ahead:3, files:[file]});
  assert.equal(p.next(), undefined);
  p.pick(p.repos[0], file);
  const a = p.next();
  p.pick(p.repos[1], {...file,group:'Unstaged'});
  const b = p.next();
  assert.equal(b.args.repo.root, '/web');
  assert.equal(b.args.group, 'Unstaged');
  p.finish(b, {lines:['+correct']});
  p.finish(a, {lines:['+late']});
  assert.deepEqual(p.preview.lines, ['+correct']);
  p.toggle(p.repos[0]);
  assert.equal(p.next().action, 'ahead');
});

test('errors, missing upstream and ahead are not folded into clean', () => {
  const rows = [clean,{...clean,ahead:null},{error:'missing'}, {...clean, ahead:1}, {...clean,count:2}, {...clean, conflicts:1,count:1}];
  const result = sections(rows);
  assert.deepEqual(result.clean,[clean]);
  assert.deepEqual(result.visible.slice(0,2),[rows[5],rows[4]]);
  assert.equal(result.visible.length,5);
});
