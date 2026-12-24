const FRESH = 120000;

function node(tree, id) {
  if (!tree || tree.hidden) return null;
  if (tree.id === id) return tree;
  for (const child of tree.children ?? []) {
    if (tree.type === 'stack' && tree.active !== child.id) continue;
    const found = node(child, id);
    if (found) return found;
  }
  return null;
}

export const SETUP = 'Pull Requests: in a copy of the main layout, add a block to panel → panel-body with id prs and mod pull-requests.';

export function scope(layout, visible, space, focus) {
  if (!visible || !space) return null;
  const block = node(node(node(layout, 'panel'), 'panel-body'), 'prs');
  if (block?.content?.mod !== 'pull-requests') return null;
  const remote = Boolean(space.machine || focus?.terminal?.includes('/'));
  const folder = space.folder || '';
  return {key:JSON.stringify([space.id, space.machine, folder, remote]), remote, folder, cwd:focus?.cwd || folder};
}

const known = value => Number.isInteger(value);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const conflicts = row => row.mergeable === 'CONFLICTING' || row.merge === 'DIRTY';
const isBehind = row => row.behind > 0 || (row.behind === null && row.merge === 'BEHIND');

function ci(row) {
  const shown = {SUCCESS:['CI passed','good'], PENDING:['CI running','busy'], EXPECTED:['CI running','busy'],
    FAILURE:['CI failed','bad'], ERROR:['CI failed','bad']}[row.ci];
  if (shown) return shown;
  return row.ci === null && row.kind === 'mine' ? ['No CI','quiet'] : ['CI unknown','quiet'];
}

function review(row) {
  if (row.decision === 'APPROVED') return ['Approved','good'];
  if (row.decision === 'CHANGES_REQUESTED') return ['Changes requested','bad'];
  if (row.approvals > 0) return [`${plural(row.approvals, 'approval')}, needs more`,'busy'];
  if (row.draft) return null;
  if (!known(row.requested)) return ['Review unknown','quiet'];
  return row.requested ? [`Waiting for ${plural(row.requested, 'review')}`,'quiet'] : ['No reviewers','busy'];
}

function sync(row) {
  if (conflicts(row)) return ['Conflicts','bad'];
  if (isBehind(row)) return [row.behind ? `${row.behind} behind` : 'Behind','busy'];
  return row.mergeable === 'MERGEABLE' && row.behind === 0 ? null : ['Sync unknown','quiet'];
}

// What a row says about a PR. A missing value is called unknown, never left out or shown as fine.
export function states(row) {
  const request = row.kind === 'request';
  const all = [row.draft && ['Draft','quiet']];
  if (request ? !row.available : !row.known) all.push(['Status unknown','quiet']);
  else if (request) {
    all.push(row.again && ['Asked again','busy'], row.team && ['Team request','quiet'], ci(row), conflicts(row) && ['Conflicts','bad']);
  } else {
    all.push(ci(row), review(row),
      !known(row.threads) ? ['Comments unknown','quiet'] : row.threads > 0 && [`${plural(row.threads, 'open thread')}`,'busy'], sync(row));
  }
  return all.filter(Boolean).map(([text, tone]) => ({text, tone}));
}

// Commands to hand to an agent. The panel never runs one itself.
export function actions(row) {
  // Always name the host: an agent's default can be another one (GH_HOST).
  const selector = `${row.host}/${row.repo}#${row.number}`;
  if (row.kind === 'request') {
    return row.available && !row.draft ? [{label:'Review', command:`/review-pr ${selector}`, send:true}] : [];
  }
  if (!row.known) return [];
  const list = [];
  if (row.threads > 0 || row.decision === 'CHANGES_REQUESTED') {
    list.push({label:'Address comments', command:`/review-comments ${selector}`, send:true});
  }
  if (!row.draft && row.requested === 0 && row.approvals === 0 && !['APPROVED','CHANGES_REQUESTED'].includes(row.decision)) {
    list.push({label:'Request review', command:`/request-review ${row.url}`, send:true});
  }
  // Rebase acts on whatever branch is checked out, so the person picks where it runs.
  if (conflicts(row) || isBehind(row)) {
    list.push({label:'Rebase', command:'/rebase', send:false, note:`Run it in a checkout of ${row.branch || 'the PR’s branch'}.`});
  }
  return list;
}

export const sendTargets = (agents, space) =>
  agents.filter(a => a.space === space && a.status === 'idle' && !a.address.includes('/'));

export function sent(result, name) {
  if (!result) return `Not confirmed · check ${name} before trying again`;
  return result.code === 0 ? `Sent to ${name}` : `Not sent · ${name} is no longer idle`;
}

export class PullRequests {
  constructor({read, enabled, now = Date.now, changed = () => {}}) {
    Object.assign(this, {read, enabled, now, changed});
    this.visit = null;
    this.byRoot = new Map();
  }

  // Results belong to a workspace, so a late one can never land in another Space.
  get lists() {
    return this.byRoot.get(this.visit?.scope?.root) ?? null;
  }

  get busy() {
    return Boolean(this.visit?.locating || this.lists?.mine.loading || this.lists?.requests.loading);
  }

  // Opening the panel, switching Space or moving an unfixed Space's focus looks up the workspace.
  // Staying open never reads GitHub again by itself.
  async sync(context) {
    const old = this.visit;
    if (!context) { this.visit = null; return; }
    const same = old?.key === context.key;
    if (same && (context.remote || old.cwd === context.cwd || old.scope?.fixed)) return;
    await this.locate({...context, scope:same ? old.scope : null});
  }

  async locate(visit, force = false) {
    this.visit = visit;
    if (visit.remote) return;
    visit.locating = true;
    const scope = await this.read('scope', {folder:visit.folder, cwd:visit.cwd});
    if (this.visit !== visit) return;
    visit.locating = false;
    visit.scope = scope;
    this.changed();
    await this.load(force);
  }

  async refresh() {
    if (this.visit && !this.busy) await this.locate({...this.visit}, true);
  }

  async load(force = false) {
    const {root, repos, error} = this.visit?.scope ?? {};
    if (error || !repos?.length || !this.enabled(root)) return;
    if (!this.byRoot.has(root)) this.byRoot.set(root, {mine:{rows:[]}, requests:{rows:[]}});
    const lists = this.byRoot.get(root);
    await Promise.all(['mine','requests'].map(async kind => {
      const list = lists[kind];
      if (list.loading || (!force && !list.error && this.now() - list.at < FRESH)) return;
      list.loading = true;
      this.changed();
      const {rows, problems, error} = await this.read(kind, {root, repos});
      Object.assign(list, error ? {error} : {rows, problems, error:undefined, at:this.now()}, {loading:false});
      this.changed();
    }));
  }

  forget() {
    this.byRoot.delete(this.visit?.scope?.root);
  }
}
