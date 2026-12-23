// The configuration selects adapters, never executables, arguments or credential locations.
const providers = new Map([
  ['claude', {label:'Claude', source:'claude-code-usage', parse:claude}],
  ['claude-secondary', {label:'Claude · second profile'}],
  ['codex', {label:'Codex', source:'codex-cli-account', parse:codex}],
  ['openrouter', {label:'OpenRouter', source:'openrouter-account-credits', parse:router}],
]);

function profiles(raw) {
  const config = raw === null ? {providers:[...providers.keys()]} : JSON.parse(raw);
  const {providers:ids, labels = {}} = config;
  if (Object.keys(config).some(k => k !== 'providers' && k !== 'labels') || !Array.isArray(ids) ||
      new Set(ids).size !== ids.length || !ids.every(id => providers.has(id)) ||
      !labels || typeof labels !== 'object' || Array.isArray(labels) || Object.entries(labels).some(([id, label]) =>
        !providers.has(id) || typeof label !== 'string' || !label.trim() || label.length > 40 || /[\u0000-\u001f\u007f]/.test(label))) {
    throw new Error('Invalid configuration');
  }
  return ids.map(id => ({id, ...providers.get(id), label:labels[id] ?? providers.get(id).label}));
}

// Format the helper's decimal strings directly. Never derive a balance from rounded totals.
function decimal(value, usd) {
  if (typeof value !== 'string' || value.length > 384) return null;
  const parts = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(value);
  if (!parts || !Number.isFinite(Number(value)) || Math.abs(Number(parts[4] ?? 0)) > 324) return null;
  const digits = parts[2] + (parts[3] ?? '');
  const end = parts[2].length + Number(parts[4] ?? 0) + 2;
  const rounded = BigInt(end > 0 ? digits.padEnd(end, '0').slice(0, end) : '0') + (digits[end] >= '5' ? 1n : 0n);
  const cents = String(rounded).padStart(3, '0');
  const whole = cents.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fraction = usd ? cents.slice(-2) : cents.slice(-2).replace(/0+$/, '');
  return `${parts[1]}${usd ? '$' : ''}${whole}${fraction ? '.' + fraction : ''}`;
}
export const money = value => decimal(value, true);

function limit(label, data) {
  const used = data?.usedPercent;
  const reset = typeof data?.resetsAt === 'string' ? Date.parse(data.resetsAt) : NaN;
  return {label, used:Number.isFinite(used) && used >= 0 ? used : null,
    reset:Number.isFinite(reset) ? reset : null, passed:data?.resetPassed === true};
}

function claude(report) {
  if (!Array.isArray(report.windows) || report.windows.length > 32) throw new Error('Invalid windows');
  const windows = report.windows.map(w => {
    const name = w.label === 'Current session' ? 'Session' : w.label === 'Current week (all models)' ? 'Weekly'
      : /^Current week \([\w .-]{1,28}\)$/.test(w.label) ? `Weekly · ${w.label.slice(14,-1)}` : 'Other limit';
    return limit(name, w);
  });
  return {windows};
}

function codex(report) {
  const c = report.credits;
  let credits = null;
  if (c?.kind === 'unlimited') credits = 'Unlimited';
  if (c?.kind === 'balance' && /^\d+(?:\.\d+)?$/.test(c.balance)) credits = decimal(c.balance, false);
  return {windows:[limit('Weekly', report.weekly)], credits};
}

function router(report) {
  const c = report.credits;
  if (c?.unit !== 'credits') throw new Error('Invalid units');
  return {remaining:money(c.derived?.remainingCredits), purchased:money(c.reported?.totalCredits), spent:money(c.reported?.totalUsage)};
}

const errors = new Map([
  ['claude-cli-missing', 'Claude CLI not found'], ['codex-cli-missing', 'Codex CLI not found'],
  ['timeout', 'Timed out'], ['not-configured', 'Keyring project not configured'],
  ['key-helper-missing', 'Keyring helper not found'], ['credential-unavailable', 'Keyring entry unavailable'],
  ['authorization', 'Access denied'], ['unexpected-response', 'Unexpected response'],
]);

const overrides = [
  'CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY',
  'CODEX_HOME', 'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN', 'OPENROUTER_API_KEY',
].flatMap(name => ['-u', name]);

async function read({id, label, source, parse}, exec, home, now) {
  const row = {id, label};
  if (!source) return {...row, error:'Unavailable · separate environment'};
  try {
    // Only the default host profiles, even when Herdr was opened from a project shell.
    const args = [...overrides, `${home}/bin/${id}-quota`, '--timeout-ms','10000'];
    const result = await exec('/usr/bin/env', args, {cwd:home, timeout:13000});
    if (result.code === 127 || result.code === 126) return {...row,error:'Helper or Node unavailable'};
    if (result.stdout.length > 65536) throw new Error('Oversize');
    const data = JSON.parse(result.stdout);
    if (data.schemaVersion !== 1 || data.source !== source) throw new Error('Unexpected source');
    if (result.code !== 0 || data.status !== 'ok') return {...row, error:errors.get(data.error?.kind) ?? 'Usage unavailable'};
    const at = typeof data.fetchedAt === 'string' ? Date.parse(data.fetchedAt) : NaN;
    if (!Number.isFinite(at) || at > now + 30000) throw new Error('Invalid timestamp');
    return {...row, at, ...parse(data)};
  } catch {
    return {...row, error:'Usage unavailable'}; // Never forward helper output or host errors to the UI.
  }
}

export class Usage {
  busy = false;
  rows = [];
  error = null;
  async refresh(config, exec, home, now = Date.now()) {
    if (this.busy) return;
    this.busy = true;
    try {
      const entries = profiles(await config());
      this.rows = await Promise.all(entries.map(entry => read(entry, exec, home, now)));
      this.error = entries.length ? null : 'No providers enabled';
    } catch {
      this.rows = [];
      this.error = 'Check account-usage.json';
    } finally {
      this.busy = false;
    }
  }
}

export const stale = (row, now) => row.at != null && now - row.at >= 15 * 60000;

export function windowState(w, now) {
  const expired = w.passed || (w.reset !== null && w.reset <= now);
  return {expired, value:expired || w.used === null ? '—' : `${w.used}%`};
}

export function summary(rows, now) {
  return rows.filter(r => r.id !== 'claude-secondary').map(r => {
    const week = r.windows?.find(w => w.label === 'Weekly');
    const value = week ? windowState(week, now).value : r.remaining ?? '—';
    return {label:r.label, value, stale:stale(r,now), weekly:r.id !== 'openrouter'};
  });
}
