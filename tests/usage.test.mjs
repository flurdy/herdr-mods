import assert from 'node:assert/strict';
import test from 'node:test';
import { Usage, summary, windowState, stale, money, visible, quotaGauge, compactSegments } from '../mods/account-usage/model.js';

const now = Date.parse('2026-03-04T09:00:00.000Z');
const reset = new Date(now + 3600000).toISOString();
const weekly = {usedPercent: 73.4, resetsAt: reset, resetPassed: false};
const reports = {
  claude: {source: 'claude-code-usage', windows: [
    {...weekly, label:'Current session', usedPercent:0},
    {...weekly, label:'Current week (all models)'},
    {...weekly, label:'Current week (Fable)', usedPercent:104},
  ]},
  codex: {source: 'codex-cli-account', weekly, credits:{kind:'balance',balance:'126.4375'}},
  openrouter: {source:'openrouter-account-credits', credits:{unit:'credits',
    reported:{totalCredits:'50',totalUsage:'62.345'}, derived:{remainingCredits:'-12.345'}}},
};
const result = (fields, code = 0) => ({code, stdout:JSON.stringify({schemaVersion:1, status:'ok',
  fetchedAt:new Date(now).toISOString(), ...fields})});
function fixture(config = null, overrides = {}) {
  const calls = [];
  const usage = new Usage('/app');
  const refresh = (at = now, auto = false, shown = () => true) => usage.refresh(async () => typeof config === 'function' ? config() : config, async (cmd, args, options) => {
    calls.push({cmd,args,options});
    if (cmd === 'python3') return overrides.profile(args.at(-1));
    const name = args.at(-3).split('/').pop().replace('-quota','');
    if (name in overrides) return overrides[name]();
    return result(reports[name]);
  }, '/example', at, auto, shown);
  return {usage, calls, refresh};
}

test('manual refresh, single flight, fixed local helpers and no secondary account lookup', async () => {
  const {usage, calls, refresh} = fixture();
  assert.equal(calls.length, 0);
  const first = refresh();
  assert.equal(usage.busy, true);
  await Promise.all([first,refresh()]);
  assert.equal(usage.busy, false);
  assert.equal(calls.length, 3);
  for (const {cmd,args,options} of calls) {
    assert.equal(cmd, '/usr/bin/env');
    assert.match(args.at(-3), /^\/example\/bin\/(claude|codex|openrouter)-quota$/);
    assert.ok(args.includes('CLAUDE_CONFIG_DIR'));
    assert.ok(args.includes('CODEX_HOME'));
    assert.deepEqual(args.slice(-2), ['--timeout-ms','10000']);
    assert.deepEqual(options, {cwd:'/example',timeout:13000});
  }
  assert.deepEqual(usage.rows.map(row=>row.id), ['claude','codex','openrouter']);
  const [claude, codex, router] = usage.rows;
  assert.deepEqual(claude.windows.map(w=>w.used),[0,73.4,104]);
  assert.equal(codex.credits,'126.44');
  assert.equal(router.remaining,'-$12.35');
  assert.equal(router.purchased,'$50.00');
  assert.equal(router.spent,'$62.35');
  assert.deepEqual(summary(usage.rows,now).map(x=>x.value),['0%','73.4%','-$12.35']);
  assert.equal(stale(claude,now),false);
  assert.equal(stale(claude,now+900000),true);
  assert.equal(windowState(claude.windows[1],now+3600000).expired,true);
  assert.equal(summary(usage.rows,now+3600000)[0].value,'—');
});

test('Pi account gauges round before choosing colour and rounding up the filled share', () => {
  for (const [used, tone, five, three] of [
    [0,'ansi2',0,0], [0.49,'ansi2',0,0], [0.5,'ansi2',1,1], [20,'ansi2',1,1],
    [39.49,'ansi2',2,2], [39.5,'ansi3',2,2], [40,'ansi3',2,2], [42,'ansi3',3,2],
    [74.49,'ansi3',4,3], [74.5,'ansi1',4,3], [75,'ansi1',4,3], [104,'ansi1',5,3],
  ]) {
    assert.deepEqual(quotaGauge(used,5),{tone,filled:five});
    assert.deepEqual(quotaGauge(used,3),{tone,filled:three});
  }
  assert.equal(quotaGauge(null,5),null);
  assert.equal(quotaGauge(NaN,5),null);
});

test('narrow reminder keeps gauges, while tooltips and panel retain precise values', async () => {
  const {usage,refresh} = fixture();
  await refresh();
  const cells = summary(usage.rows,now);
  assert.deepEqual(cells.map(c=>c.used),[0,73.4,null]);
  assert.deepEqual([275,230,185,160].map(px=>compactSegments(px,cells).claude),[5,5,5,5]);
  assert.equal(compactSegments(185,cells.slice(0,2)).claude,5);
  assert.equal(cells[2].compact,'-$12');
  assert.equal(cells[2].value,'-$12.35');
  assert.equal(usage.rows[2].remaining,'-$12.35');
  assert.ok(summary(usage.rows,now+3600000).every(c=>c.used===null));
});

test('compact credit rounds from the source, preserving signs and sub-dollar balances', () => {
  for (const [raw,expected] of [['38.57','$39'],['38.499','$38'],['999.5','$1,000'],
    ['-12.5','-$13'],['0.41','$0.41'],['-0.17','-$0.17'],['0','$0.00'],[null,null]]) {
    assert.equal(money(raw,true),expected);
  }
});

test('Claude only switches to an urgent, higher all-models week or a usable fallback', async () => {
  const {usage,refresh} = fixture();
  await refresh();
  const [session,week] = usage.rows[0].windows;
  for (const [s,w,suffix,value] of [[5,10,'5h','5%'],[5,79,'5h','5%'],[5,80,'wk','80%'],
    [92,85,'5h','92%'],[90,90,'5h','90%'],[null,21,'wk','21%'],[23,null,'5h','23%']]) {
    session.used = s; week.used = w;
    const cell = summary(usage.rows,now)[0];
    assert.deepEqual([cell.suffix,cell.value],[suffix,value]);
  }
  week.used = 95; week.reset = now;
  assert.equal(summary(usage.rows,now)[0].value,'23%');
});

test('from 230px one Claude group holds both windows without querying again', async () => {
  const {usage,refresh,calls} = fixture();
  await refresh();
  const [claude] = usage.rows;
  const [session,week] = claude.windows;
  const values = width => summary(usage.rows,now,width).map(c=>[c.label,c.suffix,c.value,c.week?.value]);
  const rest = [['Codex','wk','73.4%',undefined],['OpenRouter','','-$12.35',undefined]];
  assert.deepEqual(values(229),[['Claude','5h','0%',undefined],...rest]);
  for (const width of [230,269,320,480]) {
    assert.deepEqual(values(width),[['Claude','5h','0%','73.4%'],...rest]);
  }
  for (const width of [160,229,230,248,255,269,270,319,320,480]) {
    const fit = compactSegments(width,summary(usage.rows,now,width));
    assert.equal(fit.claude,width >= 230 && width < 270 ? 3 : 5);
    assert.equal(fit.codex,5);
    assert.equal(fit.short,width < 320);
  }
  week.used = 91;
  assert.deepEqual(values(229),[['Claude','wk','91%',undefined],...rest]);
  assert.deepEqual(values(269),[['Claude','5h','0%','91%'],...rest]);
  week.reset = now;
  assert.deepEqual(values(269),[['Claude','5h','0%',undefined],...rest]);
  week.reset = null;
  session.used = null;
  assert.deepEqual(values(269),[['Claude','wk','91%',undefined],...rest]);
  claude.windows.shift(); // A weekly-only account has no session window at all.
  for (const width of [185,229,230,269,480]) {
    assert.deepEqual(values(width),[['Claude','wk','91%',undefined],...rest]);
    assert.equal(compactSegments(width,summary(usage.rows,now,width)).claude,5);
  }
  assert.equal(calls.length,3);
});

test('only a visible summary or selected Usage panel counts, never the rail or hidden stack', () => {
  const sidebar = {id:'sidebar',size:{px:270},children:[{id:'usage-summary'}]};
  const stack = {type:'stack',active:'beads',children:[{id:'usage'},{id:'beads'}]};
  const panel = {id:'panel',children:[stack]};
  const tree = {children:[sidebar,panel]};
  assert.equal(visible(tree,true),true);
  assert.equal(visible(tree,false),false);
  sidebar.size.px = 44;
  assert.equal(visible(tree,true),false);
  stack.active = 'usage';
  assert.equal(visible(tree,false),true);
  panel.hidden = true;
  assert.equal(visible(tree,false),false);
  sidebar.size.px = 270; sidebar.hidden = true;
  assert.equal(visible(tree,true),false);
});

const period = 300000;
const autoConfig = JSON.stringify({autoRefresh:true,openrouterProject:'test-project'});

test('automatic checks require opt-in, visibility after config read, and a five-minute shared cooldown',async()=>{
  const manual = fixture();
  await manual.refresh(now,true);
  assert.equal(manual.calls.length,0);
  const {calls,refresh,usage} = fixture(autoConfig);
  await refresh(now,true,()=>false);
  assert.equal(calls.length,0);
  await Promise.all([refresh(now,true),refresh(now,true)]);
  assert.equal(calls.length,3);
  for (const {args} of calls) assert.equal(args.includes('SECRET_API_KEY_PROJECT=test-project'),args.at(-3).includes('openrouter'));
  assert.doesNotMatch(JSON.stringify(usage.rows),/test-project/);
  await refresh(now+period-1,true);
  assert.equal(calls.length,3);
  await refresh(now+period,true);
  assert.equal(calls.length,6);
  await refresh(now+period+1000);
  assert.equal(calls.length,9);
});

test('fast reports publish while slow ones are still pending',async()=>{
  let finish;
  const {usage,refresh} = fixture(autoConfig,{claude:()=>new Promise(resolve=>{finish=resolve})});
  const task = refresh(now,true);
  await new Promise(setImmediate);
  assert.equal(usage.busy,true);
  assert.equal(usage.rows[2].remaining,'-$12.35');
  assert.equal(usage.rows[0].loading,true);
  finish(result(reports.claude));
  await task;
  assert.equal(usage.busy,false);
  assert.equal(usage.rows[0].windows.length,3);
});

test('back off individual failures and stop automatic Claude checks on unexpected responses',async()=>{
  const {calls,refresh} = fixture(autoConfig,{
    claude:()=>result({...reports.claude,status:'error',error:{kind:'unexpected-response'}},1),
    codex:()=>{throw new Error('timeout')},
  });
  for (let i=0;i<=3;i++) await refresh(now+i*period,true);
  const count = name => calls.filter(c=>c.args.at(-3).includes(name)).length;
  assert.equal(count('claude'),1);
  assert.equal(count('codex'),3);
  assert.equal(count('openrouter'),4);
});

const personal = {label:'One', personalHost:'first'};
const box = {label:'Two', distrobox:'second'};
const reportAt = usedPercent => result({...reports.claude, windows:[{label:'Current session',usedPercent}]});

test('one personal account uses only the fixed launcher and never enters the reminder', async()=>{
  const {usage,calls,refresh} = fixture(JSON.stringify({providers:['claude'],claudeProfiles:[personal]}),
    {profile:()=>reportAt(91)});
  await refresh();
  assert.deepEqual(usage.rows.map(row=>[row.label,row.windows[0].used]), [['Claude',0],['One',91]]);
  assert.deepEqual(calls[1], {cmd:'python3',args:['-IB','/app/mods/account-usage/claude_profile.py','personalHost','first'],
    options:{cwd:'/example',timeout:17000}});
  for (const width of [160,300]) assert.deepEqual(summary(usage.rows,now,width).map(c=>c.label),['Claude']);
});

test('profiles retain independent readings and backoff across reorder and relabel',async()=>{
  const profiles = [personal,box,{label:'Three',distrobox:'third'}];
  const hits = [];
  const {usage,refresh,calls} = fixture(()=>JSON.stringify({autoRefresh:true,claudeProfiles:profiles}),{
    profile:name=>{
      hits.push(name);
      if (name==='first') return result({...reports.claude,status:'error',error:{kind:'unexpected-response'}},1);
      if (name==='second') return {code:22,stdout:'private detail'};
      return reportAt(76);
    },
  });
  await refresh(now,true);
  assert.deepEqual(usage.rows.map(r=>r.label),['Claude','One','Two','Three','Codex','OpenRouter']);
  assert.deepEqual(calls[2].args.slice(-2),['distrobox','second']);
  assert.match(usage.rows[1].error,/paused/);
  assert.match(usage.rows[2].error,/not running/i);
  profiles.reverse();
  profiles[1] = {...box,label:'Renamed'};
  for (let i=1;i<=3;i++) await refresh(now+i*period,true);
  assert.deepEqual(hits,['first','second','third','third','second','third','third','second']);
  assert.equal(usage.rows[1].windows[0].used,76);
  assert.equal(usage.rows[2].label,'Renamed');
  assert.doesNotMatch(JSON.stringify(usage.rows),/private detail/);
  assert.deepEqual(summary(usage.rows,now).map(c=>c.label),['Claude','Codex','OpenRouter']);
  await refresh(now+4*period);
  assert.equal(hits.at(-1),'first');
});

test('a missing profile clears only its own gauges; no fallback or label-based reuse',async()=>{
  let selected = personal;
  const {usage,refresh,calls} = fixture(()=>JSON.stringify({providers:['claude'],claudeProfiles:[selected,box]}),{
    profile:name=>name==='missing' ? {code:20,stdout:'private'} : reportAt(name==='first' ? 14 : 81),
  });
  await refresh();
  assert.deepEqual(usage.rows.map(row=>row.windows[0].used),[0,14,81]);
  selected = {...personal,personalHost:'missing'};
  await refresh();
  assert.match(usage.rows[1].error,/host profile unavailable/);
  assert.deepEqual(usage.rows.map(row=>row.windows?.[0].used),[0,undefined,81]);
  assert.equal(calls.filter(c=>c.cmd==='/usr/bin/env').length,2);
});

test('disabled Claude skips extras; invalid sources, paths, labels and duplicates fail before exec',async()=>{
  const disabled = fixture(JSON.stringify({providers:['codex'],claudeProfiles:[box]}));
  await disabled.refresh();
  assert.equal(disabled.calls.length,1);
  for (const claudeProfiles of [null,{},[null],[personal,personal],[{...box,...personal}],
    [{...box,distrobox:'-x'}],[{...personal,personalHost:'../elsewhere'}],[{...box,command:'x'}],
    [{...personal,label:''}],[{...box,label:'bad\nlabel'}]]) {
    const {calls,usage,refresh} = fixture(JSON.stringify({claudeProfiles}));
    await refresh();
    assert.equal(calls.length,0);
    assert.ok(usage.error);
  }
});

test('invalid project selectors and non-boolean opt-in fail closed',async()=>{
  for (const config of [{autoRefresh:'true'}, {autoRefresh:true,openrouterProject:'bad=value'},
    {openrouterProject:'../bad'}, {openrouterProject:42}, {openrouterProject:''}]) {
    const {calls,usage,refresh} = fixture(JSON.stringify(config));
    await refresh();
    assert.equal(calls.length,0);
    assert.ok(usage.error);
  }
});

test('unknown is not zero; no weekly substitution, expired readings or invented credits', async () => {
  const {usage,refresh} = fixture(null, {
    claude:()=>result({...reports.claude,windows:[{label:'Current week (Fable)',usedPercent:90},
      {label:'Current session',usedPercent:null}]}),
    codex:()=>result({...reports.codex,weekly:{...weekly,resetPassed:true},credits:{kind:'unlimited'}}),
    openrouter:()=>result({...reports.openrouter,credits:{unit:'credits',reported:{totalCredits:'1',totalUsage:'1'}}}),
  });
  await refresh();
  assert.equal(usage.rows[0].windows[1].used,null);
  assert.deepEqual(summary(usage.rows,now).map(x=>x.value),['—','—','—']);
  assert.equal(usage.rows[1].credits,'Unlimited');
  assert.equal(money('0'),'$0.00');
  assert.equal(money('1.005'),'$1.01');
  assert.equal(money(null),null);
  assert.equal(money('1e-7'),'$0.00');
});

test('local choices change order and labels, never supply commands or account paths',async()=>{
  const {usage,calls,refresh} = fixture(JSON.stringify({providers:['codex','claude-secondary'],labels:{codex:'Example'}}));
  await refresh();
  assert.equal(calls.length,1);
  assert.equal(usage.rows[0].label,'Example');
  assert.match(usage.rows[1].error, /claudeProfiles/);
  assert.equal(summary(usage.rows,now).length,1);
  for(const cfg of ['{','null','{}','{"providers":["../bin/x"]}','{"providers":["codex","codex"]}',
    '{"providers":["claude"],"configDir":"/other"}', '{"providers":["constructor"]}']) {
    const bad=fixture(cfg);await bad.refresh();
    assert.equal(bad.calls.length,0);
    assert.ok(bad.usage.error);
  }
});

test('failures stay per provider, clear prior data and never surface command output',async()=>{
  const overrides={};
  const {usage,refresh} = fixture(null,overrides);
  await refresh();
  overrides.claude=()=>{throw new Error('raw host text')};
  overrides.openrouter=()=>result({...reports.openrouter,status:'error',error:{kind:'not-configured',message:'raw host text'}},1);
  await refresh();
  assert.doesNotMatch(JSON.stringify(usage),/raw host text/);
  assert.equal(usage.rows[0].windows,undefined);
  assert.equal(usage.rows[1].credits,'126.44');
  assert.match(usage.rows[2].error,/project/i);
  for(const bad of [result(reports.claude),result({...reports.codex,schemaVersion:2}),
    result({...reports.codex,fetchedAt:'invalid'}),result(reports.codex,1),{code:0,stdout:'not JSON'}]) {
    overrides.codex=()=>bad;
    await refresh();
    assert.ok(usage.rows[1].error);
  }
});
