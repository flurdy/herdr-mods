// Only registered checkouts count. Alternate worktrees can share commits with
// their primary checkout and are shown separately in the Changes panel.
export function parseCounts(data, root) {
  const count = n => Number.isSafeInteger(n) && n >= 0;
  const {repositories, successfulSources, unavailableSources, noUpstreamSources = 0} = data;
  if (data.version !== 1 || !Array.isArray(repositories) || repositories.length !== successfulSources ||
      !count(unavailableSources) || !count(noUpstreamSources) || !(successfulSources + unavailableSources + noUpstreamSources)) {
    throw new Error('Invalid workspace counts');
  }
  const seen = new Set();
  const rows = repositories.map(({repository, path, ahead, behind}) => {
    if (typeof repository !== 'string' || !repository || (path !== '.' && path !== `repos/${repository}`) ||
        seen.has(path) || !count(ahead) || !count(behind)) throw new Error('Invalid checkout counts');
    seen.add(path);
    return {name:path === '.' ? root.split('/').pop() : repository, ahead, behind};
  });
  return {rows, unavailable:unavailableSources, noUpstream:noUpstreamSources};
}

export function directions({rows, unavailable, noUpstream}, display, standalone = false) {
  const lines = [];
  function summary(field, verb) {
    const changed = rows.filter(r => r[field] > 0);
    if (!changed.length) return false;
    const total = changed.reduce((n, r) => n + r[field], 0);
    const across = standalone ? '' : ` across ${changed.length} repo${changed.length === 1 ? '' : 's'}`;
    lines.push(`${total} commit${total === 1 ? '' : 's'} to ${verb}${across}`);
    return true;
  }
  const up = summary('ahead', 'push'), down = summary('behind', 'pull');
  const changes = standalone ? [] : rows.filter(r => r.ahead || r.behind);
  if (changes.length) lines.push('');
  for (const {name, ahead, behind} of changes) {
    const counts = [ahead && `↑${ahead}`, behind && `↓${behind}`].filter(Boolean).join(' ');
    lines.push(`${display(name)}  ${counts}`);
  }
  if (unavailable) lines.push(`${unavailable} unavailable`);
  if (noUpstream) lines.push(`${noUpstream} without upstream`);
  return {up, down, hint:lines.join('\n')};
}

export async function workspaceRoot(folder, cwd, exists) {
  if (folder?.startsWith('/') && await exists(`${folder}/workspace.json`)) return folder;
  for (let path = cwd; path?.startsWith('/') && path !== '/'; path = path.slice(0, path.lastIndexOf('/'))) {
    if (path !== folder && await exists(`${path}/workspace.json`)) return path;
  }
  return null;
}

// Share one short-lived read between Spaces pointing at the same workspace.
export class WorkspaceCounts {
  constructor() { this.cache = new Map(); }

  read(root, query, now) {
    const hit = this.cache.get(root);
    if (hit && now < hit.until) return hit.value;
    const value = query(root).then(data => parseCounts(data, root));
    this.cache.set(root, {value, until:now + 10000});
    return value;
  }

  prune(roots) {
    for (const root of this.cache.keys()) if (!roots.has(root)) this.cache.delete(root);
  }
}

// One queued workspace probe at a time, independent of the existing per-repo
// reads used for folder placement. A result belongs only to its original visit.
export class SpaceDirections {
  constructor() {
    this.counts = new WorkspaceCounts();
    this.visits = new Map();
    this.busy = false;
  }

  clear() {
    this.visits.clear();
    this.counts.prune(new Set());
  }

  update(spaces, panes, now, changed, enabled, cx, exists, query) {
    const live = new Set();
    const cwds = new Map();
    for (const pane of panes) {
      if (pane.cwd && (pane.focused || !cwds.has(pane.tab))) cwds.set(pane.tab, pane.cwd);
    }
    for (const space of spaces) {
      if (space.machine) continue;
      const {id, folder} = space;
      live.add(id);
      const cwd = cwds.get(space.tabs.find(tab => tab.active)?.id) || folder;
      const old = this.visits.get(id);
      if (!old || old.folder !== folder || (old.cwd !== cwd && old.root !== folder)) {
        this.visits.set(id, {id, folder, cwd, due:now});
      } else {
        old.cwd = cwd;
        if (changed.has(id) && old.root) old.due = Math.min(old.due, Math.max(now, old.last + 10000));
      }
    }
    for (const id of this.visits.keys()) if (!live.has(id)) this.visits.delete(id);
    if (this.busy) return;
    const visit = [...this.visits.values()].find(v => v.due <= now);
    if (!visit || !enabled()) return;
    this.busy = true;
    visit.last = now;
    visit.due = now + 60000;
    const previous = visit.data;
    const current = () => this.visits.get(visit.id) === visit && enabled();
    cx.spawn(async cx => {
      try {
        const root = await workspaceRoot(visit.folder, visit.cwd, exists);
        if (!current()) return;
        visit.root = root;
        const data = root ? await this.counts.read(root, query, now) : null;
        if (current()) visit.data = data;
      } catch {
        if (current()) visit.data = visit.root ? {rows:[], unavailable:1, failed:true} : null;
      } finally {
        this.busy = false;
        this.counts.prune(new Set([...this.visits.values()].map(v => v.root)));
        if (!current()) visit.due = 0;
        else if (previous !== visit.data) cx.notify();
      }
    });
  }
}

export function openChanges(id, active, run, afterSwitch, request) {
  const show = () => {
    if (active() !== id) return;
    request({id, at:Date.now()});
    run('layout.select', {stack:'panel-body', child:'changes'});
    run('layout.show', {id:'panel'});
  };
  if (active() === id) return show();
  run('space.select', {id});
  // Let sheet-tabs restore the selection of the destination Space first.
  afterSwitch(show);
}
