import assert from 'node:assert/strict';
import test from 'node:test';
import {Panel, beadSections, scope} from '../mods/workspace-changes/model.js';

const panel = active => ({id:'panel',children:[{id:'panel-body',type:'stack',active,
  children:['beads','changes'].map(id => ({id,content:{mod:'workspace-changes',props:{beads:id==='beads'}}}))}]});
const layout = panel('beads');
const here = (id = 'a', machine = null) => scope(layout,true,{id,machine,folder:'/desk'},{cwd:'/api'},true);

test('only the selected stack child reads, including on Files and when closed', () => {
  for (const active of ['files','changes','beads']) {
    const tree = panel(active);
    for (const beads of [false,true]) {
      assert.equal(Boolean(scope(tree,true,{id:'a'},null,beads)),active === (beads ? 'beads' : 'changes'));
      assert.equal(scope(tree,false,{id:'a'},null,beads),null);
    }
  }
});

test('filter by project and machine, with unrestricted tasks included and backlog separate', () => {
  const rows = [{name:'workspace', ready:[
    {id:'a',priority:2,machines:['desk','laptop'],projects:['web']},
    {id:'b',priority:4,projects:['web']}, {id:'c',priority:1,machines:['desk']},
  ]}, {name:'api',ready:[{id:'a',priority:1}]}];
  const ids = filter => beadSections(rows,filter).map(g=>g.rows.map(r=>r.id));
  assert.deepEqual(ids({repo:'web',machine:'laptop'}), [[],['a'],[],[],['b']]);
  assert.deepEqual(ids({repo:'workspace',machine:'phone'}), [[],[],[],[],['b']]);
  assert.deepEqual(ids({repo:'api'}), [[],['a'],[],[],[]]);
});

test('detail selection is immediate, lazy and exact to the owning store and visit', () => {
  const p = new Panel();
  p.sync(here());
  p.finish(p.next(),{stores:stores().slice(0,2)});
  for (let i=0;i<2;i++) p.finish(p.next(),{ready:[{id:'same',priority:1}]});
  const [a,b] = beadSections(p.stores)[1].rows;
  assert.equal(p.next(),undefined);
  p.toggleBead(a);
  assert.equal(p.expanded.item.store,'workspace');
  assert.equal(p.expanded.item.id,'same');
  const first=p.next();
  assert.equal(first.action,'detail');
  assert.deepEqual(first.args,{root:'/workspace',issue:'same'});
  p.toggleBead(b);
  assert.equal(p.expanded.item.store,'api');
  const second=p.next();
  assert.equal(second.args.root,'/api');
  p.finish(second,{description:'correct'});
  p.finish(first,{description:'wrong'});
  assert.equal(p.expanded.description,'correct');
  p.toggleBead(b);
  assert.equal(p.expanded,null);
  p.toggleBead(a);
  const late=p.next();
  p.sync(null);
  p.finish(late,{description:'late'});
  assert.equal(p.expanded,null);
});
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
  assert.deepEqual(groups.map(g=>g.label),['In progress','Ready','Blocked','Deferred','Backlog']);
  assert.deepEqual(groups[1].rows.map(r=>[r.store,r.id]),[['api','next'],['api','same']]);
  assert.equal(groups[2].rows[0].store,'root');
  assert.equal(groups[3].rows[0].store,'root');
});
