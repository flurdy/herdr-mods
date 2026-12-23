import assert from 'node:assert/strict';
import test from 'node:test';
import { Usage, summary, windowState, stale, money } from '../mods/account-usage/model.js';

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
  const usage = new Usage();
  const refresh = () => usage.refresh(async () => config, async (cmd, args, options) => {
    calls.push({cmd,args,options});
    const name = args.at(-3).split('/').pop().replace('-quota','');
    if (name in overrides) return overrides[name]();
    return result(reports[name]);
  }, '/example', now);
  return {usage, calls, refresh};
}

test('manual refresh only, single flight, fixed local helpers and no secondary account lookup', async () => {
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
  const [claude, secondary, codex, router] = usage.rows;
  assert.match(secondary.error, /Unavailable/);
  assert.deepEqual(claude.windows.map(w=>w.used),[0,73.4,104]);
  assert.equal(codex.credits,'126.44');
  assert.equal(router.remaining,'-$12.35');
  assert.equal(router.purchased,'$50.00');
  assert.equal(router.spent,'$62.35');
  assert.deepEqual(summary(usage.rows,now).map(x=>x.value),['73.4%','73.4%','-$12.35']);
  assert.equal(stale(claude,now),false);
  assert.equal(stale(claude,now+900000),true);
  assert.equal(windowState(claude.windows[1],now+3600000).expired,true);
  assert.equal(summary(usage.rows,now+3600000)[0].value,'—');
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
  assert.equal(usage.rows[2].credits,'Unlimited');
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
  assert.equal(usage.rows[2].credits,'126.44');
  assert.match(usage.rows[3].error,/project/i);
  for(const bad of [result(reports.claude),result({...reports.codex,schemaVersion:2}),
    result({...reports.codex,fetchedAt:'invalid'}),result(reports.codex,1),{code:0,stdout:'not JSON'}]) {
    overrides.codex=()=>bad;
    await refresh();
    assert.ok(usage.rows[2].error);
  }
});
