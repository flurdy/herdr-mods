// Keep the space id, not the repo: several named spaces can start in the same directory.
export function sync(saved, live, root, icons = {}, colors = {}) {
  const groups = new Map();
  for (const item of root) if (typeof item !== "string" && !item.on) groups.set(item.id,item.spaces);
  const records = new Map(saved.map(b => [b.id, {...b, group:groups.has(b.group) ? b.group : null}]));
  for (const s of live) {
    if (s.machine) continue;
    if (!s.named) { records.delete(s.id); continue; }
    const b = records.get(s.id) ?? {id:s.id, dir:s.folder || "~", group:null};
    b.name = s.name;
    b.icon = icons[s.id] ?? null;
    b.color = colors[s.id] ?? null;
    delete b.restore;
    if (root.includes(s.id)) b.group = null;
    for (const [id,members] of groups) if (members.includes(s.id)) b.group = id;
    records.set(s.id,b);
  }
  return [...records.values()];
}
export const edit = (bs,id,dir) => bs.map(b => b.id === id ? {...b,dir} : b);
export const forget = (bs,id) => bs.filter(b => b.id !== id);
export const rebind = (bs,id,next) => forget(bs,next).map(b => b.id === id ? {...b,id:next,restore:true} : b);
export const target = b => ({name:b.name,folder:b.dir,machine:""});

// A new id may not yet appear when space.new returns. Restore once it does,
// then let the live picker own edits, including a deliberate reset.
export function restore(saved, live, current, field) {
  const next = {...current};
  for (const b of saved) {
    if (b.restore && b[field] && live.some(s => s.id === b.id && s.named && !s.machine))
      next[b.id] = b[field];
  }
  return next;
}
