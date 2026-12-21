import {div} from "gpui-kit";
import {h_flex} from "gpui-base";
import {checking,exec,home,machines,notify,pickFolder,run,setShared,shared,spaces} from "herdr";
import {EMOJI,letterMark,spaceTile} from "./marks.js";
import {lettersOn,markFill} from "./colors.js";
import {edit,forget,rebind,restore,sync,target} from "./bookmarks.js";
import * as model from "./model.js";
const KEY = "project-spaces.bookmarks";
const read = () => shared(KEY) ?? [];
const save = bs => setShared(KEY,bs);
const live = id => spaces().some(s => s.id === id);
const opening = new Set();
const fail = e => notify({title:"Project bookmark",body:String(e?.message ?? e),level:"error"});

export function update(root,initial) {
  if (checking() || !machines().some(m => !m.name && m.layout === "ready")) return [];
  const old = shared(KEY);
  const all = spaces();
  const saved = old ?? (initial ? [initial] : []);
  const styles = (key,field) => {
    const current = shared(key) ?? {};
    const next = restore(saved,all,current,field);
    if (JSON.stringify(current) !== JSON.stringify(next)) setShared(key,next);
    return next;
  };
  const bs = sync(saved,all,root,styles("space.icons","icon"),styles("space.colors","color"));
  if (JSON.stringify(bs) !== JSON.stringify(old)) save(bs);
  return bs.filter(b => !all.some(s => s.id === b.id));
}

export function commands(id,closed) {
  if (!read().some(b => b.id === id)) return [];
  const rows = [{label:"Set reopen folder…",icon:"folder",act:() => run("project-spaces.choose-"+id)}];
  if (closed) rows.push({label:"Forget bookmark",icon:"minus",act:() => {
    if (!live(id) && !opening.has(id)) save(forget(read(),id));
  }});
  return rows;
}

export async function choose(id) {
  try {
    const dir = await pickFolder({prompt:"Reopen this project in…"});
    if (dir) save(edit(read(),id,dir));
  } catch(e) { fail(e); }
}

async function reopen(id,cx) {
  const b = read().find(x => x.id === id);
  if (!b || live(id) || opening.has(id)) return;
  opening.add(id);
  try {
    const args = target(b);
    if (args.folder === "~") args.folder = home();
    const r = await exec("herdr-app",["do","space.new",JSON.stringify(args)],{timeout:30000});
    if (r.code !== 0) throw Error(r.stderr || "Cannot open project. Check its reopen folder.");
    const next = JSON.parse(r.stdout).space;
    if (typeof next !== "string" || !next) throw Error("Herdr returned no space id.");
    const m = model.load();
    model.moveSpace(m,next,{folder:model.folder(m,b.group)?.id ?? null});
    model.save(m);
    save(rebind(read(),id,next));
  } catch(e) { fail(e); }
  finally { opening.delete(id); cx.notify(); }
}

export function row(view,b,t,indent) {
  const letters = lettersOn(), fill = markFill(t,b.color,letters);
  const mark = b.icon ? spaceTile(b.icon,fill)
    : letters ? letterMark(b.name,fill) : view.dotMark(EMOJI.exec(b.name)?.[0],fill,null);
  return {reveal:false,el:h_flex().id("saved-"+b.id).h(28).flex_none().pl(8+indent).pr(8).gap(7)
    .items_center().rounded(7).text_color(t.dim).cursor_pointer().hover(s => s.bg(t.hover))
    .tooltip("Reopen in "+b.dir+" · Right-click for options")
    .on_click((_e,cx) => cx.spawn(task => reopen(b.id,task)))
    .on_mouse_down("right",() => view.menu("bookmark",{id:b.id}))
    .child(h_flex().size(18).flex_none().opacity(0.55).child(mark)).child(div().flex_1().truncate().child(b.name))};
}
