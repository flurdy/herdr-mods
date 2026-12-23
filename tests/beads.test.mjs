import assert from 'node:assert/strict';
import test from 'node:test';
import {Panel, beadSections, scope} from '../mods/workspace-changes/model.js';

const layout = {id:'panel',children:[{id:'panel-body',active:'changes'}]};
const here = (id = 'a', machine = null) => ({...scope(layout,true,{id,machine,folder:'/desk'},{cwd:'/api'}), beads:true});
const stores = () => ['workspace','api','web'].map(name => ({name,root:'/'+name}));

test('Beads takes the existing panel slots, drops hidden work and ignores late responses', () => {
  const panel = new Panel();
  panel.sync(here());
  const scan = panel.next();
  assert.equal(scan.action,'stores');
  panel.finish(scan,{anchor:'/desk',fixed:true,stores:stores()});
  const first = panel.next(), second = panel.next();
  assert.equal(first.action,'issues');
  assert.equal(panel.next(),undefined);
  panel.sync({...here(),cwd:'/elsewhere'});
  assert.equal(panel.visit,first.visit);
  panel.sync(null);
  panel.finish(first,{ready:[{id:'old'}]});
  assert.equal(panel.next(),undefined);
  panel.sync(here('b','remote'));
  assert.equal(panel.next(),undefined);
  panel.sync(here('b'));
  assert.equal(panel.next().args.remembered,undefined);
  panel.finish(second,{error:'wrong Space'});
  assert.deepEqual(panel.stores,[]);
});

test('switching to Git or refreshing invalidates reads and preserves per-Space discovery', () => {
  const p = new Panel();
  p.sync(here());
  p.finish(p.next(),{anchor:'/desk',fixed:true,stores:[{name:'bad',error:'missing'}]});
  assert.equal(p.next(),undefined);
  p.sync(here(),true);
  const again = p.next();
  assert.equal(again.args.remembered,'/desk');
  p.sync({...here(),beads:false});
  p.finish(again,{stores:stores()});
  assert.deepEqual(p.stores,[]);
  assert.equal(p.next().action,'discover');
});

test('same IDs in independent stores stay separate; blocked never appears as ready', () => {
  const a = {id:'same',priority:2}, b = {id:'next',priority:1};
  const groups = beadSections([{name:'root',ready:[a],blocked:[a],deferred:[a]},
    {name:'api',ready:[a,b]}, {name:'web',in_progress:[b]}]);
  assert.deepEqual(groups.map(g=>g.label),['In progress','Ready','Blocked','Deferred']);
  assert.deepEqual(groups[1].rows.map(r=>[r.store,r.id]),[['api','next'],['api','same']]);
  assert.equal(groups[2].rows[0].store,'root');
  assert.equal(groups[3].rows[0].store,'root');
});
