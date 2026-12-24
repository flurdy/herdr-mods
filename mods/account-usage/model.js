// The configuration selects adapters and a keyring project, never executables or credentials.
const defaults = ['claude','codex','openrouter'];
const providers = new Map([
  ['claude', {label:'Claude', source:'claude-code-usage', parse:claude}],
  ['claude-secondary', {label:'Claude · second profile'}],
  ['codex', {label:'Codex', source:'codex-cli-account', parse:codex}],
  ['openrouter', {label:'OpenRouter', source:'openrouter-account-credits', parse:router}],
]);

const validLabel = value => typeof value === 'string' && value.trim() && value.length <= 40 && !/[\u0000-\u001f\u007f]/.test(value);
const validName = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value);

function extraClaude(profile) {
  const kind = Object.hasOwn(profile, 'personalHost') ? 'personalHost' : 'distrobox';
  const name = profile[kind];
  if (Object.keys(profile).length !== 2 || !validName(name) || !validLabel(profile.label)) {
    throw new Error('Invalid Claude profile');
  }
  return {...providers.get('claude'), id:`claude:${kind}:${name}`, kind, name, label:profile.label};
}

function profiles(raw) {
  const config = raw === null ? {autoRefresh:false} : JSON.parse(raw);
  const {providers:ids = defaults, labels = {}, autoRefresh = false,
    openrouterProject, claudeProfiles = []} = config;
  const allowed = ['providers','labels','autoRefresh','openrouterProject','claudeProfiles'];
  if (!Object.keys(config).length || Object.keys(config).some(k => !allowed.includes(k)) ||
      typeof autoRefresh !== 'boolean' || (openrouterProject !== undefined && !validName(openrouterProject)) ||
      !Array.isArray(ids) || !ids.every(id => providers.has(id)) || !Array.isArray(claudeProfiles) ||
      !labels || typeof labels !== 'object' || Array.isArray(labels) || Object.entries(labels).some(([id, label]) =>
        !providers.has(id) || !validLabel(label))) {
    throw new Error('Invalid configuration');
  }
  const extras = claudeProfiles.map(extraClaude);
  const keys = ids.concat(extras.map(entry => entry.id));
  if (new Set(keys).size !== keys.length) throw new Error('Duplicate account');
  const entries = ids.flatMap(id => {
    const entry = {id, ...providers.get(id), label:labels[id] ?? providers.get(id).label};
    return id === 'claude' ? [entry, ...extras] : [entry];
  });
  return {entries, autoRefresh, openrouterProject};
}

// Format the helper's decimal strings directly. Never derive a balance from rounded totals.
function decimal(value, usd, compact = false) {
  if (typeof value !== 'string' || value.length > 384) return null;
  const parts = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(value);
  if (!parts || !Number.isFinite(Number(value)) || Math.abs(Number(parts[4] ?? 0)) > 324) return null;
  const digits = parts[2] + (parts[3] ?? '');
  const dollarsOnly = compact && Math.abs(Number(value)) >= 1;
  const end = parts[2].length + Number(parts[4] ?? 0) + (dollarsOnly ? 0 : 2);
  const rounded = BigInt(end > 0 ? digits.padEnd(end, '0').slice(0, end) : '0') + (digits[end] >= '5' ? 1n : 0n);
  const amount = String(rounded).padStart(dollarsOnly ? 1 : 3, '0');
  const whole = (dollarsOnly ? amount : amount.slice(0, -2)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fraction = dollarsOnly ? '' : usd ? amount.slice(-2) : amount.slice(-2).replace(/0+$/, '');
  return `${parts[1]}${usd ? '$' : ''}${whole}${fraction ? '.' + fraction : ''}`;
}
export const money = (value, compact = false) => decimal(value, true, compact);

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
  const balance = c.derived?.remainingCredits;
  return {remaining:money(balance), compact:money(balance,true),
    purchased:money(c.reported?.totalCredits), spent:money(c.reported?.totalUsage)};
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

const profileErrors = new Map([
  [20, 'Private host profile unavailable'], [21, 'Local Podman or Distrobox unavailable'],
  [22, 'Distrobox not running'], [23, 'Distrobox needs a separate home'],
  [125, 'Distrobox execution failed'], [126, 'Profile helper unavailable'], [127, 'Profile helper or Node unavailable'],
]);

function query({id,kind,name}, exec, home, app, project) {
  if (kind) return exec('python3', ['-IB', `${app}/mods/account-usage/claude_profile.py`, kind, name],
    {cwd:home, timeout:17000});
  const args = [...overrides];
  if (id === 'openrouter' && project) args.push(`SECRET_API_KEY_PROJECT=${project}`);
  args.push(`${home}/bin/${id}-quota`, '--timeout-ms','10000');
  return exec('/usr/bin/env', args, {cwd:home, timeout:13000});
}

async function read(entry, exec, home, app, now, project) {
  const {id, label, source, parse} = entry;
  const row = {id, label};
  if (!source) return {...row, error:'Replace claude-secondary with claudeProfiles'};
  try {
    const result = await query(entry,exec,home,app,project);
    if (entry.kind && profileErrors.has(result.code)) return {...row,error:profileErrors.get(result.code)};
    if (result.code === 127 || result.code === 126) return {...row,error:'Helper or Node unavailable'};
    if (result.stdout.length > 65536) throw new Error('Oversize');
    const data = JSON.parse(result.stdout);
    if (data.schemaVersion !== 1 || data.source !== source) throw new Error('Unexpected source');
    if (result.code !== 0 || data.status !== 'ok') {
      const kind = data.error?.kind;
      // Like Pi, never keep calling Claude if /usage might have invoked a model.
      const stopped = parse === claude && kind === 'unexpected-response';
      return {...row, stopped, error:stopped ? 'Unexpected response · auto checks paused' : errors.get(kind) ?? 'Usage unavailable'};
    }
    const at = typeof data.fetchedAt === 'string' ? Date.parse(data.fetchedAt) : NaN;
    if (!Number.isFinite(at) || at > now + 30000) throw new Error('Invalid timestamp');
    return {...row, at, ...parse(data)};
  } catch {
    // Never forward helper output or host errors to the UI.
    return {...row, error:entry.kind ? 'Profile usage unavailable' : 'Usage unavailable'};
  }
}

// Stack children and hidden columns stay mounted. Only a visible reading warrants a check.
export function visible(node, compact) {
  if (!node || node.hidden) return false;
  if (compact && node.id === 'sidebar' && node.size?.px < 160) return false;
  if (node.id === (compact ? 'usage-summary' : 'usage')) return true;
  return (node.children ?? []).some(child => (node.type !== 'stack' || node.active === child.id) && visible(child,compact));
}

const period = 5 * 60000;
export class Usage {
  busy = false;
  rows = [];
  error = null;
  revision = 0;
  next = 0;
  retry = new Map();

  constructor(app) {
    this.app = app;
  }

  async refresh(config, exec, home, now = Date.now(), automatic = false, shown = () => true) {
    if (this.busy || (automatic && now < this.next)) return;
    this.busy = true;
    this.revision++;
    try {
      const {entries, autoRefresh, openrouterProject} = profiles(await config());
      if (automatic && !shown()) return;
      this.automatic = autoRefresh;
      this.next = autoRefresh ? now + period : Infinity;
      if (automatic && !autoRefresh) return;
      this.error = entries.length ? null : 'No providers enabled';
      const previous = new Map(this.rows.map(row => [row.id, row]));
      this.rows = entries.map(({id,label}) => ({id,label,loading:true}));
      await Promise.all(entries.map(async (entry,i) => {
        const {id,label} = entry;
        const backoff = this.retry.get(id);
        if (automatic && backoff?.until > now) {
          this.rows[i] = {id,label,error:backoff.error};
          return;
        }
        const last = previous.get(id);
        if (last?.at && last.label === label) this.rows[i] = last;
        const row = await read(entry,exec,home,this.app,now,openrouterProject);
        if (entry.source && row.error) {
          const delay = Math.min((backoff?.delay ?? period / 2) * 2, 30 * 60000);
          this.retry.set(id,{delay,until:row.stopped ? Infinity : now + delay,error:row.error});
        } else this.retry.delete(id);
        this.rows[i] = row;
        this.revision++;
      }));
    } catch {
      this.next = Infinity;
      this.automatic = false;
      this.rows = [];
      this.error = 'Check account-usage.json';
    } finally {
      this.busy = false;
      this.revision++;
    }
  }
}

export const stale = (row, now) => row.at != null && now - row.at >= 15 * 60000;

export function windowState(w, now) {
  const expired = w.passed || (w.reset !== null && w.reset <= now);
  return {expired, value:expired || w.used === null ? '—' : `${w.used}%`};
}

// Match Pi's account gauges: round once for both the thresholds and the fill.
export function quotaGauge(used, count) {
  if (!Number.isFinite(used)) return null;
  const percent = Math.max(0, Math.min(100, Math.round(used)));
  const tone = percent >= 75 ? 'ansi1' : percent >= 40 ? 'ansi3' : 'ansi2';
  return {tone, filled:Math.ceil(percent / 100 * count)};
}

export function compactSegments(width, cells) {
  const paired = cells.some(c => c.week);
  const room = width - 16 - 6 * (cells.length - 1);
  const short = paired ? cells.length === 3 && width < 320 : room < 70 * cells.length;
  // Only the paired gauges have inline labels competing for horizontal space.
  return {short, claude:paired && width < 270 ? 3 : 5, codex:5};
}

export function summary(rows, now, width = 0) {
  return rows.filter(r => defaults.includes(r.id)).map(r => {
    const current = label => r.windows?.find(w => w.label === label && w.used !== null && !windowState(w,now).expired);
    const week = current('Weekly'), session = current('Session');
    const cell = pick => {
      const suffix = r.id === 'openrouter' ? '' : pick?.label === 'Session' ? '5h' : 'wk';
      const value = pick ? `${pick.used}%` : r.remaining ?? (r.loading ? '…' : '—');
      return {id:r.id, label:r.label, value, compact:r.compact, used:pick?.used ?? null, stale:stale(r,now), suffix};
    };
    if (width >= 230 && r.id === 'claude' && session && week) return {...cell(session), week:cell(week)};
    return cell(!session || (week?.used >= 80 && week.used > session.used) ? week : session);
  });
}
