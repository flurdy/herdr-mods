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

export function setupHint(beads) {
  return `In a copy of the main layout, use panel → panel-body → ${beads ? 'beads' : 'changes'} for this block. ` +
    (beads ? 'Set props.beads to true.' : 'Change only the Changes block’s mod to workspace-changes.');
}

export function scope(layout, visible, space, focus, beads = false) {
  if (!visible || !space) return null;
  const body = node(node(layout, 'panel'), 'panel-body');
  const id = beads ? 'beads' : 'changes';
  if (body?.type !== 'stack' || body.active !== id) return null;
  const block = body.children?.find(child => child.id === id && !child.hidden);
  if (block?.content?.mod !== 'workspace-changes' || (block.content.props?.beads === true) !== beads) return null;
  const remote = Boolean(space.machine || focus?.terminal?.includes('/'));
  const folder = space.folder || '';
  return { key: JSON.stringify([space.id, space.machine, folder, remote]), remote, folder, cwd: focus?.cwd || folder, beads };
}

export function beadSections(stores, {repo, machine} = {}) {
  const groups = {in_progress:'In progress', ready:'Ready', blocked:'Blocked', deferred:'Deferred', backlog:'Backlog'};
  const rows = {in_progress:[], ready:[], blocked:[], deferred:[], backlog:[]};
  for (const store of stores) {
    const blocked = new Set((store.blocked ?? []).map(row => row.id));
    for (const key of ['in_progress','ready','blocked','deferred']) {
      for (const item of store[key] ?? []) {
        if (key === 'ready' && blocked.has(item.id)) continue;
        if (repo && repo !== store.name && !item.projects?.includes(repo)) continue;
        if (machine && item.machines?.length && !item.machines.includes(machine)) continue;
        const group = key === 'ready' && item.priority === 4 ? 'backlog' : key;
        rows[group].push({...item, group:groups[group], store:store.name, root:store.root,
          key:JSON.stringify([group,store.root,item.id])});
      }
    }
  }
  return Object.entries(groups).map(([key,label]) => ({key,label,
    rows:rows[key].sort((a,b) => a.priority - b.priority)}));
}

function rank(row) {
  if (row.conflicts) return 0;
  if (row.count) return 1;
  if (row.error || row.loading) return 2;
  if (row.ahead || row.behind) return 3;
  return row.ahead == null ? 4 : 5;
}

export function sections(rows, anchor) {
  const root = anchor ? rows.find(r => r.root === anchor) : undefined;
  const sorted = rows.filter(r => r !== root).sort((a,b) => rank(a) - rank(b));
  return { root, visible: sorted.filter(r => rank(r) !== 5), clean: sorted.filter(r => rank(r) === 5) };
}

const identity = ({path, root, common}) => ({path, root, common});

export class Panel {
  constructor() {
    this.active = 0;
    this.focused = false;
    this.visit = null;
    this.queue = [];
    this.repos = [];
    this.trees = [];
    this.serial = 0;
    this.anchors = new Map();
    this.stores = [];
  }

  get workspaceDisabled() {
    return Boolean(this.visit?.remote || this.visit?.workspaceError || this.visit?.workspace === false);
  }

  get workspaceHint() {
    if (this.visit?.remote) return 'Workspace Changes is local only';
    if (this.visit?.workspaceError) return this.visit.workspaceError;
    if (this.visit?.workspace === false) return 'No workspace.json in the Space folder or above the focused directory';
    return this.visit?.anchor ?? 'Looking for workspace.json…';
  }

  sync(context, force = false) {
    const old = this.visit;
    if (old?.key !== context?.key) this.focused = false;
    if (!force && old?.key === context?.key && old?.beads === context?.beads) {
      if (!context || context.remote || old.cwd === context.cwd) return;
      if (old.beads && (old.fixed || old.members?.some(root =>
        context.cwd === root || context.cwd.startsWith(root + '/')))) return;
      // Preserve expanded rows and the current patch when moving among members.
      if (!this.focused && old.workspace && (old.fixed || this.repos.some(r =>
        r.root && (context.cwd === r.root || context.cwd.startsWith(r.root + '/'))))) return;
    }
    this.queue = [];
    this.repos = [];
    this.stores = [];
    this.expanded = null;
    this.trees = [];
    this.preview = null;
    this.showClean = this.showTrees = this.scanned = false;
    this.message = '';
    this.visit = context && {...context};
    if (!context) return;
    if (context.remote) {
      this.message = `${context.beads ? 'Beads' : 'Changes'} is local only · remote Space`;
      return;
    }
    const {folder, cwd} = context;
    const remembered = this.anchors.get(context.key);
    if (context.beads) {
      const deadline = Date.now() + 15000;
      this.add('stores', {folder, cwd, remembered}, result => {
        if (result.error) { this.message = result.error; return; }
        const {anchor, members, fixed, stores, projects} = result;
        Object.assign(this.visit, {anchor, members, fixed});
        if (anchor) this.anchors.set(context.key, anchor);
        else this.anchors.delete(context.key);
        this.stores = stores;
        if (!stores.length) this.message = 'No Beads in this project';
        for (const store of stores) {
          if (store.error) continue;
          store.loading = true;
          this.add('issues', {root:store.root, projects}, result => {
            Object.assign(store, result, {loading:false});
          }, deadline);
        }
      }, deadline);
      return;
    }
    const deadline = Date.now() + 10000;
    this.add('discover', {folder, cwd, focused:this.focused, remembered}, result => {
      const {workspace, anchor, fixed, workspaceError} = result;
      Object.assign(this.visit, {workspace, anchor, fixed, workspaceError});
      if (anchor) this.anchors.set(context.key, anchor);
      else if (workspace === false) this.anchors.delete(context.key);
      if (result.error) { this.message = result.error; return; }
      this.repos = result.repos;
      for (const repo of this.repos) this.inspect(repo, deadline);
    }, deadline);
  }

  // Outstanding reads keep their slots across Space switches. Only the exact
  // visit that requested a result may consume it or enqueue dependent reads.
  add(action, args, apply, deadline = Date.now() + 10000) {
    this.queue.push({ action, args, apply, deadline, visit:this.visit });
  }

  next() {
    if (this.active >= 2 || !this.queue.length) return;
    this.active++;
    return this.queue.shift();
  }

  finish(job, result) {
    this.active--;
    if (this.visit === job.visit) job.apply(result);
  }

  toggleBead(item) {
    this.queue = this.queue.filter(job => job.action !== 'detail');
    if (!item || this.expanded?.key === item.key) {
      this.expanded = null;
      return;
    }
    const selected = this.expanded = {item, key:item.key, serial:++this.serial, loading:true};
    this.add('detail', {root:item.root, issue:item.id}, result => {
      if (this.expanded === selected) Object.assign(selected, result, {loading:false});
    });
  }

  inspect(repo, deadline) {
    if (repo.error) return;
    repo.loading = true;
    this.add('status', {repo:identity(repo)}, result => {
      Object.assign(repo, result, {loading:false});
    }, deadline);
  }

  toggle(repo) {
    repo.open = !repo.open;
    if (!repo.open && this.preview?.repo === repo) this.pick(null);
    if (!repo.open || !repo.ahead) return;
    if (repo.outgoing) return;
    repo.outgoing = {loading:true};
    this.add('ahead', {repo:identity(repo)}, result => {
      if (!repo.open) { repo.outgoing = null; return; }
      if (result.commits && !result.limited && result.commits.length !== repo.ahead) {
        repo.outgoing = {error:'Commit count changed · refresh'};
        return;
      }
      repo.outgoing = result;
      if (result.commits?.length === 1) this.toggleCommit(repo, result.commits[0]);
    });
  }

  toggleCommit(repo, commit) {
    commit.open = !commit.open;
    if (!commit.open && this.preview?.commit === commit) this.pick(null);
    if (!commit.open || commit.details) return;
    commit.details = {loading:true};
    this.add('files', {repo:identity(repo), sha:commit.sha}, result => { commit.details = result; });
  }

  toggleTrees() {
    this.showTrees = !this.showTrees;
    if (!this.showTrees && this.trees.includes(this.preview?.repo)) this.pick(null);
    if (this.scanned) return;
    this.scanned = true;
    const seen = new Set(this.repos.map(r => r.root)), common = new Set();
    const deadline = Date.now() + 10000;
    for (const repo of this.repos) {
      if (!repo.common || common.has(repo.common)) continue;
      common.add(repo.common);
      this.add('worktrees', {repo:identity(repo)}, result => {
        if (result.error) this.trees.push({name:repo.name,error:result.error});
        for (const tree of result.repos ?? []) {
          if (tree.root && seen.has(tree.root)) continue;
          seen.add(tree.root);
          if (tree.name !== repo.name) tree.name = `${repo.name} / ${tree.name}`;
          this.trees.push(tree);
          this.inspect(tree, deadline);
        }
      }, deadline);
    }
  }

  pick(repo, file, commit) {
    this.queue = this.queue.filter(job => job.action !== 'diff');
    if (!repo || (this.preview?.repo === repo && this.preview.file === file)) {
      this.preview = null;
      return;
    }
    const selected = {repo, file, commit, serial:++this.serial, loading:true};
    this.preview = selected;
    this.add('diff', {repo:identity(repo), group:file.group, path:file.path, sha:commit?.sha}, result => {
      if (this.preview === selected) Object.assign(selected, result, {loading:false});
    });
  }
}
