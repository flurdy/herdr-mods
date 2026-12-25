import assert from 'node:assert/strict';
import test from 'node:test';
import {readServers, scope, url, Poll} from '../mods/project-spaces/server-model.js';

const home = '/home/example', cwd = `${home}/code/web`;
const layout = {id:'panel',children:[{id:'panel-body',type:'stack',active:'servers',children:[
  {id:'servers',content:{mod:'project-spaces',props:{servers:true}}}, {id:'files'}]}]};
const space = {id:'one',machine:null,tabs:[{id:'a'},{id:'b'}]};
const panes = [{pane:'1',tab:'a',terminal:'t1',cwd:home},{pane:'2',tab:'b',terminal:'t2',cwd,name:'API'},
  {pane:'3',tab:'c',terminal:'t3',cwd},{pane:'4',tab:'a',terminal:null}];
const terminals = [1,2,3].map(n=>({address:`t${n}`,foreground:{pid:n+10}}));
const context = (s=space, ps=panes) => scope(layout,true,s,ps,terminals);

test('only the visible Servers tab of a local Space supplies terminal roots',()=>{
  assert.equal(scope(layout,false,space,panes,terminals),null);
  assert.equal(scope({...layout,hidden:true},true,space,panes,terminals),null);
  assert.equal(scope({children:[{...layout.children[0],active:'files'}]},true,space,panes,terminals),null);
  assert.ok(context({...space,machine:'remote'}).remote);
  assert.ok(context(space,[{...panes[0],terminal:'elsewhere/t1'}]).remote);
  assert.deepEqual(context().terms.map(t=>t.pid),[11,12]);
  assert.notEqual(context().key,context({...space,id:'two'}).key);
  const changedJob = [{address:'t1',foreground:{pid:90}},terminals[1]];
  assert.equal(scope(layout,true,space,panes,changedJob).key,context().key);
});

const projects = JSON.stringify([{Name:'app',ConfigFiles:`${cwd}/dev/compose.yml`},
  {Name:'other',ConfigFiles:`${home}/code/web2/compose.yml`}]);
const container = (service,ports,project='app',state='running') => JSON.stringify({project,service,ports,state,status:'Up',dependsOn:''});
const docker = [container('api','0.0.0.0:3000->80/tcp, [::]:3000->80/tcp, 443/tcp'),
  container('api','127.0.0.1:3001->80/tcp'),container('db','0.0.0.0:5432->5432/tcp'),
  container('worker',''),container('old','','app','exited'),container('foreign','','other')].join('\n');
const ok = stdout => ({code:0,stdout});

test('later terminal matches Compose once; map only published ports; focus by actual pane',async()=>{
  const calls = [];
  const exec = async (cmd,args,options)=>{
    calls.push([cmd,args,options]);
    if(cmd==='python3') return ok(JSON.stringify({rows:[{terminal:1,port:5173,name:'Vite',runtime:'Node.js',local:true}],error:null}));
    return ok(args.includes('ps') ? docker : projects);
  };
  const result = await readServers(context(space,[...panes,{...panes[1],terminal:'t4',pane:'5'}]),exec,home,'/app');
  assert.deepEqual(result.errors,[]);
  assert.deepEqual(result.native.map(r=>[r.name,r.term.pane,r.detail]),[['Vite','2','Node.js · API']]);
  assert.deepEqual(result.compose.map(r=>[r.name,r.ports.map(p=>p.port)]),[['api',[3000,3001]],['db',[5432]],['worker',[]]]);
  assert.equal(url(result.compose[0].ports[0]),'http://localhost:3000');
  assert.equal(url(result.compose[1].ports[0]),null);
  assert.equal(url({port:3000,local:false}),null);
  assert.equal(url({port:'3000/redirect',local:true}),null);
  assert.equal(calls.length,3);
  for(const [cmd,args,options] of calls){
    assert.ok(options.timeout<=6000);
    if(cmd==='python3') assert.deepEqual(JSON.parse(args.at(-1)),[11,12,null]);
    else {
      assert.ok(args.includes('--host=unix:///var/run/docker.sock'));
      assert.ok(args.includes('ls') || args.includes('ps'));
    }
  }
});

test('Docker results survive missing native discovery, including port ranges and private bindings',async()=>{
  const exec = async (cmd,args)=>{
    if (cmd==='python3') throw Error('private');
    return ok(args.includes('ps') ? container('demo','[::]:8080-8081->80-81/tcp, 192.0.2.1:8000->80/tcp, 53/udp') : projects);
  };
  const result = await readServers(context(),exec,home,'/app');
  assert.equal(result.errors.length,1);
  assert.match(result.errors[0],/Python/);
  assert.deepEqual(result.compose[0].ports.map(url),['http://localhost:8080','http://localhost:8081',null]);
});

test('partial data survives missing tools, permission errors and malformed responses',async()=>{
  for(const failure of [{code:1,stderr:'private'},ok('bad'),null]) {
    const exec = async cmd => {
      if(cmd==='python3') return ok(JSON.stringify({rows:[],error:'Limited permissions'}));
      if(failure===null) throw Error('private');
      return failure;
    };
    const result = await readServers(context(),exec,home,'/app');
    assert.equal(result.errors.length,2);
    assert.match(result.errors.join(' '),/Docker/);
    assert.doesNotMatch(JSON.stringify(result),/private/);
  }
});

test('no reads hidden or remote; one in flight; never publish across Space switches',async()=>{
  let view = null, finish;
  let hits = 0;
  const model = new Poll(()=>view,()=>{ hits++; return new Promise(resolve=>{finish=resolve;}); });
  await model.refresh();
  view=context({...space,machine:'remote'});
  await model.refresh();
  assert.equal(hits,0);
  view=context();
  const first=model.refresh();
  await model.refresh();
  assert.equal(hits,1);
  view=context({...space,id:'two'});
  finish({native:[1]});
  await first;
  assert.equal(model.data,null);
  const second=model.refresh();
  finish({native:[2]});
  await second;
  assert.deepEqual(model.data.native,[2]);
  const third=model.refresh();
  finish({native:[]});
  await third;
  assert.deepEqual(model.data.native,[]);
  view=null;
  await model.refresh();
  assert.equal(model.data,null);
});
