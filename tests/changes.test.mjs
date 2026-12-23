import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import { Panel, scope, sections, setupHint } from '../mods/workspace-changes/model.js';

const space = { id: 'A', folder: '/desk', machine: null };
const changes = {id:'changes', type:'block', content:{mod:'workspace-changes', props:{bare:true}}};
const body = {id:'panel-body', type:'stack', active:'changes', children:[changes]};
const layout = {id:'panel', children:[body]};
const here = (cwd = '/api', s = space) => scope(layout, true, s, {cwd});
const repo = name => ({name, root: '/' + name, path: '/desk/repos/' + name});
const clean = {count: 0, files: [], branch: 'main', ahead: 0, behind: 0, common: '/api/.git'};

test('standalone Changes needs no other Workbench mod; misplaced and hidden panels never read', () => {
  assert.equal(here().beads, false);
  const check = tree => scope(tree, true, space, {cwd:'/api'});
  for (const tree of [changes, {id:'panel',children:[]},
    {...layout, children:[{...body,children:[{...changes,hidden:true}]}]},
    {...layout, children:[{...body,children:[{...changes,content:{mod:'changes'}}]}]},
    {type:'stack',active:'other',children:[layout]}]) {
    assert.equal(check(tree), null);
  }
  assert.match(setupHint(false), /panel.*panel-body.*changes/);
  assert.match(setupHint(true), /panel.*panel-body.*beads/);
});

test('Workbench routes only the selected copy to the right reader', () => {
  const tree = JSON.parse(readFileSync(new URL('../layouts/workbench.json',import.meta.url)));
  const nodes = n => [n, ...(n.children ?? []).flatMap(nodes)];
  const panel = nodes(tree).find(n => n.id === 'panel');
  panel.hidden = false;
  const stack = panel.children.find(n => n.id === 'panel-body');
  for (const child of stack.children) {
    stack.active = child.id;
    for (const beads of [false,true]) {
      assert.equal(Boolean(scope(tree,true,space,null,beads)),child.id === (beads ? 'beads' : 'changes'));
    }
  }
});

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

test('worktree labels omit a repeated repo name but keep distinct names and paths', () => {
  const p = load();
  p.finish(p.next(), clean);
  p.toggleTrees();
  const linked = {...repo('api'), root:'/trees/api', path:'/trees/api'};
  p.finish(p.next(), {repos:[repo('api'), linked, repo('api-next')]});
  assert.deepEqual(p.trees.map(t => t.name), ['api', 'api / api-next']);
  assert.equal(p.next().args.repo.root, '/trees/api');
  assert.equal(p.next().args.repo.root, '/api-next');
});

test('automatic discovery follows cwd until resolved and explains missing workspaces', () => {
  const p = new Panel();
  p.sync(here('/first'));
  const old = p.next();
  p.sync(here('/plain'));
  p.finish(old, {workspace:true, anchor:'/first', repos:[repo('first')]});
  const latest = p.next();
  assert.equal(latest.args.cwd, '/plain');
  p.finish(latest, {workspace:false, repos:[repo('plain')]});
  assert.match(p.workspaceHint, /workspace\.json/);
  assert.equal(p.workspaceDisabled, true);
  p.sync(here('/desk/docs'));
  p.finish(p.next(), {workspace:true, anchor:'/desk', fixed:false, repos:[repo('api')]});
  assert.equal(p.workspaceDisabled, false);
  assert.equal(p.workspaceHint, '/desk');
  p.sync(here('/unrelated'));
  assert.equal(p.next().args.cwd, '/unrelated');
});

test('remembered workspaces survive Focused, hiding and revisiting, but never cross Spaces', () => {
  const p = new Panel();
  p.sync(here('/desk/docs'));
  p.finish(p.next(), {workspace:true, anchor:'/desk', fixed:false, repos:[repo('api'),repo('web')]});
  p.sync(here('/web/src'));
  assert.equal(p.next().action, 'status'); // already scoped; no redundant discovery
  p.focused = true;
  p.sync(here('/web/src'), true);
  const focused = p.next();
  assert.equal(focused.args.remembered, '/desk');
  p.finish(focused, {workspace:true, anchor:'/desk', repos:[repo('web')]});
  assert.equal(p.workspaceDisabled, false);
  p.sync(null);
  p.sync(here('/web', {...space, id:'another'}));
  const other = p.next();
  assert.equal(other.args.remembered, undefined);
  p.finish(other, {workspace:false, repos:[]});
  p.sync(here('/api'));
  const again = p.next();
  assert.equal(again.args.remembered, '/desk');
  p.finish(again, {workspace:false, repos:[repo('api')]});
  p.sync(here('/api'), true);
  assert.equal(p.next().args.remembered, undefined);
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

test('one outgoing commit expands once; folding it dismisses a pending preview', () => {
  const p = load();
  const [r] = p.repos;
  p.finish(p.next(), {...clean, ahead:1});
  p.toggle(r);
  const commit = {sha:'a'.repeat(40), subject:'fix: title'};
  p.finish(p.next(), {commits:[commit]});
  const files = p.next();
  assert.equal(files.action, 'files');
  assert.equal(files.args.sha, commit.sha);
  const file = {path:'README.md',group:'Committed',mark:'M'};
  p.finish(files, {files:[file]});
  p.pick(r, file, commit);
  const diff = p.next();
  assert.equal(diff.args.sha, commit.sha);
  p.toggleCommit(r, commit);
  p.finish(diff, {lines:['+late']});
  assert.equal(p.preview, null);
  p.toggleCommit(r, commit);
  assert.equal(p.next(), undefined);
});

test('a closed checkout or stale count does not trigger automatic file reads', () => {
  const p = load();
  const [r] = p.repos;
  p.finish(p.next(), {...clean, ahead:1});
  p.toggle(r);
  const pending = p.next();
  p.toggle(r);
  p.finish(pending, {commits:[{sha:'a'.repeat(40)}]});
  assert.equal(p.next(), undefined);
  p.toggle(r);
  p.finish(p.next(), {commits:[]});
  assert.match(r.outgoing.error, /refresh/);
  assert.equal(p.next(), undefined);
});

test('multiple commits start folded; equal paths in two commits have independent previews', () => {
  const p = load();
  const [r] = p.repos;
  const commits = ['a','b'].map(c => ({sha:c.repeat(40), subject:'same'}));
  p.finish(p.next(), {...clean, ahead:2});
  p.toggle(r);
  p.finish(p.next(), {commits});
  assert.equal(p.next(), undefined);
  for (const commit of commits) {
    p.toggleCommit(r, commit);
    p.finish(p.next(), {files:[{path:'README.md',group:'Committed',mark:'M'}]});
  }
  const select = c => { p.pick(r, c.details.files[0], c); return p.next(); };
  const old = select(commits[0]), latest = select(commits[1]);
  p.finish(latest, {lines:['+new']});
  p.finish(old, {lines:['+old']});
  assert.equal(p.preview.commit, commits[1]);
  assert.deepEqual(p.preview.lines, ['+new']);
});

test('workspace root is separate from sorted children and never counted as clean', () => {
  const child = {...repo('api'), name:'desk', ...clean};
  const dirty = {...repo('web'), ...clean, count:1};
  for (const state of [clean, {...clean, ahead:2}, {loading:true}, {error:'not available'}]) {
    const root = {...repo('desk'), ...state};
    const groups = sections([root, child, dirty], '/desk');
    assert.equal(groups.root, root);
    assert.deepEqual(groups.visible, [dirty]);
    assert.deepEqual(groups.clean, [child]);
  }
  const focused = sections([child]);
  assert.equal(focused.root, undefined);
  assert.deepEqual(focused.clean, [child]);
});

test('errors, missing upstream and ahead are not folded into clean', () => {
  const rows = [clean,{...clean,ahead:null},{error:'missing'}, {...clean, ahead:1}, {...clean,count:2}, {...clean, conflicts:1,count:1}];
  const result = sections(rows);
  assert.deepEqual(result.clean,[clean]);
  assert.deepEqual(result.visible.slice(0,2),[rows[5],rows[4]]);
  assert.equal(result.visible.length,5);
});
