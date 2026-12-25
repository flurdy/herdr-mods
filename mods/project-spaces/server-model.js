import { COMPOSE_PROJECT, PS_FORMAT, composeFolder, readCompose, readComposeContainers, tooWide } from './compose.js';

function shown(tree) {
  if (!tree || tree.hidden) return false;
  if (tree.id === 'servers') return tree.content?.mod === 'project-spaces' && tree.content.props?.servers === true;
  return tree.children?.some(child => (tree.type !== 'stack' || child.id === tree.active) && shown(child));
}

export function scope(layout, visible, space, panes, terminals) {
  if (!visible || !space || !shown(layout)) return null;
  const tabs = new Set(space.tabs.map(tab => tab.id));
  const members = panes.filter(p => p.terminal && tabs.has(p.tab));
  if (space.machine || members.some(p => p.terminal.includes('/'))) return {remote:true};
  const pids = new Map(terminals.map(t => [t.address, t.foreground?.pid]));
  const terms = members.map(p => {
    const pid = pids.get(p.terminal);
    return {pane:p.pane, address:p.terminal, label:p.name || p.terminal, cwd:p.cwd,
      pid:Number.isSafeInteger(pid) && pid > 1 ? pid : null};
  });
  // A new command in an existing terminal isn't a new Space. Keep polling bounded.
  const key = JSON.stringify([space.id,terms.map(t => [t.pane,t.address,t.label,t.cwd])]);
  return {terms,key};
}

const portNumber = value => Number.isInteger(value) && value > 0 && value <= 65535;
const nonWeb = new Set([22,25,53,110,143,465,587,993,995,1433,3306,5432,5672,6379,9092,11211,27017]);
export function url({port, target = port, local}) {
  if (!local || !portNumber(port) || nonWeb.has(target)) return null;
  return `http://localhost:${port}`;
}

async function listeners(terms, exec, home, app) {
  const args = ['-IB', `${app}/mods/project-spaces/servers.py`, JSON.stringify(terms.map(t => t.pid))];
  const result = await exec('python3', args, {cwd:home, timeout:5000});
  if (result.code !== 0) throw Error();
  const {rows,error} = JSON.parse(result.stdout);
  return {rows:rows.map(row => {
    const term = terms[row.terminal];
    return {...row,term,detail:[row.runtime,term.label].filter(Boolean).join(' · ')};
  }),error};
}

// Docker repeats IPv4/IPv6 bindings. Ignore exposed-only ports and never use a reported host as a URL.
function published(text, ports) {
  for (const binding of text.split(', ')) {
    if (!binding.includes('->') || !binding.endsWith('/tcp')) continue;
    const match = /^(.*):(\d+)(?:-(\d+))?->(\d+)(?:-\d+)?\/tcp$/.exec(binding);
    if (!match) throw Error();
    const [,host,start,end=start,destination] = match;
    if (!portNumber(+start) || !portNumber(+end) || +end < +start || +end - +start > 255) throw Error();
    const local = ['127.0.0.1','0.0.0.0','[::]','[::1]','::'].includes(host);
    for (let port = +start; port <= +end; port++) {
      if (local || !ports.has(port)) ports.set(port,{port,local,target:+destination + port - start});
    }
  }
}

async function containers(terms, exec, home) {
  const folders = [...new Set(terms.map(t => t.cwd?.replace(/\/+$/, '')).filter(f => f?.startsWith('/') && !tooWide(f,home)))];
  if (!folders.length) return [];
  const docker = async args => {
    const result = await exec('docker', ['--host=unix:///var/run/docker.sock', ...args], {cwd:home,timeout:5000});
    if (result.code !== 0) throw Error();
    return result.stdout;
  };
  const [list,details] = await Promise.all([
    docker(['compose','ls','--format','json']),
    docker(['ps','--filter',`label=${COMPOSE_PROJECT}`,'--format',`{${PS_FORMAT},"ports":{{json .Ports}}}`]),
  ]);
  const projects = list.trim() && readCompose(list), services = readComposeContainers(details);
  if (!projects || !services) throw Error();
  const rows = [];
  for (const project of projects) {
    if (!folders.some(f => composeFolder(project, f))) continue;
    const groups = new Map();
    for (const item of services.get(project.name) ?? []) {
      if (item.state !== 'running' || !item.service) continue;
      if (!groups.has(item.service)) groups.set(item.service,new Map());
      published(item.ports,groups.get(item.service));
    }
    for (const [name,ports] of groups) rows.push({name,project:project.name,ports:[...ports.values()]});
  }
  return rows;
}

export async function readServers({terms}, exec, home, app) {
  const [native, compose] = await Promise.allSettled([listeners(terms,exec,home,app),containers(terms,exec,home)]);
  const errors = [];
  if (!native.value) errors.push('Terminal discovery unavailable · check Python 3 and permissions');
  else if (native.value.error) errors.push(native.value.error);
  if (!compose.value) errors.push('Local Docker Compose unavailable · check daemon and socket permissions');
  return {native:native.value?.rows ?? [],compose:compose.value ?? [],errors};
}

export class Poll {
  data = null;
  busy = false;
  key = null;
  constructor(current, read) {
    this.current = current;
    this.read = read;
  }

  async refresh() {
    const view = this.current();
    if (this.key !== view?.key) {
      this.data = null;
      this.key = view?.key;
    }
    if (!view?.key || this.busy) return;
    this.busy = true;
    try {
      const data = await this.read(view);
      if (this.current()?.key === view.key && this.key === view.key) this.data = data;
    } finally {
      this.busy = false;
    }
  }
}
