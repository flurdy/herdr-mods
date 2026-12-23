import { div, svg } from 'gpui-kit';
import { h_flex, v_flex, Scrollbar } from 'gpui-base';
import { beadSections } from './model.js';

const plain = text => text.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ');
const note = (text, color) => div().flex_none().px(10).py(6).text_size(12).text_color(color).child(text);

function beadRow(t, panel, item) {
  const detail = panel.expanded?.key === item.key ? panel.expanded : null;
  const meta = [item.store, item.machines?.join(' / '), item.until?.slice(0,10)].filter(Boolean).join('  ·  ');
  const title = plain(item.title).replace(/\s+/g, ' ');
  const hint = `${title}\n${plain(meta)}  ·  ${plain(item.id)}`;
  const priority = [t.ansi1, t.blocked, t.accent, t.muted, t.dim][item.priority] ?? t.muted;
  const row = v_flex().id(item.key).w_full().flex_none().px(11).py(6).gap(3).rounded(6)
    .role('button').accessibility_label(hint).tooltip(hint).cursor_pointer().hover(s => s.bg(t.hover))
    .on_click((_,cx) => { panel.toggleBead(item); cx.notify(); })
    .child(div().w_full().whitespace_normal().line_height('18px')
      .when(!detail, el => el.max_h(36).overflow_hidden()).child(title))
    .child(h_flex().gap(7).items_center().text_size(11)
      .child(div().flex_none().font_medium().text_color(priority).child(`P${item.priority}`))
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(plain(meta))));
  if (detail) {
    const body = detail.loading ? 'Reading…' : detail.error || detail.description || 'No description';
    row.bg(t.raised).child(div().w_full().whitespace_normal().line_height('17px').mt(4)
      .text_size(12).text_color(detail.error ? t.blocked : t.muted).child(plain(body)));
  }
  return row;
}

export class BeadView {
  constructor() {
    this.folded = new Set(['blocked','deferred','backlog']);
    this.filter = {};
    this.filtering = false;
  }

  choices(list, panel, button, t) {
    const repos = new Set(panel.stores.map(s => s.name)), machines = new Set();
    for (const {rows} of beadSections(panel.stores)) {
      for (const row of rows) {
        for (const repo of row.projects ?? []) repos.add(repo);
        for (const machine of row.machines ?? []) machines.add(machine);
      }
    }
    for (const [key,title,options] of [['repo','Repository',repos],['machine','Machine',machines]]) {
      const choose = value => {
        this.filter[key] = value;
        panel.toggleBead(null);
      };
      list.child(note(title,t.muted).font_medium());
      list.child(h_flex().w_full().flex_none().flex_wrap().px(6).gap(3)
        .children(['', ...Array.from(options).sort()].map(value => button(`pick-${key}-${value}`,
          plain(value || 'All'), (this.filter[key] || '') === value, () => choose(value)))));
    }
    list.child(note('A machine also includes work with no machine restriction.',t.dim).text_size(11));
  }

  render(t, panel, button, refresh) {
    if (panel.visit && this.space !== panel.visit.key) {
      this.space = panel.visit.key;
      this.filter = {};
      this.filtering = false;
    }
    const {repo,machine} = this.filter;
    const filtered = Boolean(repo || machine);
    const header = h_flex().h(40).px(12).flex_none().gap(4).items_center().border_b(1).border_color(t.border)
      .child(div().font_semibold().text_size(14).child('Beads')).child(div().flex_1())
      .child(button('filter', 'Filter', this.filtering || filtered, () => { this.filtering = !this.filtering; }))
      .child(refresh);
    const list = v_flex().id('bead-list').absolute().inset_0().overflow_y_scroll().p(6);
    if (this.filtering) this.choices(list,panel,button,t);
    if (filtered) list.child(h_flex().flex_none().items_center().pl(10)
      .child(div().flex_1().min_w(0).truncate().text_color(t.accent).text_size(12)
        .child(plain([repo,machine].filter(Boolean).join('  ·  '))))
      .child(button('clear','Clear',false,() => { this.filter = {}; panel.toggleBead(null); })));
    const {stores,message} = panel;
    const loading = stores.filter(s => s.loading).length;
    const errors = stores.filter(s => s.error);
    if (message) list.child(note(message,t.muted));
    else if (!stores.length || loading) list.child(note('Reading Beads…',t.dim));
    for (const store of errors) list.child(note(`${plain(store.name)} · ${store.error}`,t.blocked));
    const groups = beadSections(stores, this.filter).filter(g => g.rows.length);
    if (stores.length && !loading && !errors.length && !groups.length) {
      list.child(note(filtered ? 'No matching work' : 'No unfinished work',t.muted));
    }
    for (const {key,label,rows} of groups) {
      const open = !this.folded.has(key);
      if (groups[0].key !== key || this.filtering) list.child(div().flex_none().mx(6).my(4).h(1).bg(t.border));
      list.child(h_flex().id(`group-${key}`).h(34).flex_none().gap(8).px(6).items_center()
        .cursor_pointer().rounded(6).hover(s => s.bg(t.hover)).role('button').accessibility_label(`${label}: ${rows.length}`)
        .on_click((_,cx) => { if (open) this.folded.add(key); else this.folded.delete(key); cx.notify(); })
        .child(svg(`mods/workspace-chrome/chevron-${open ? 'down' : 'right'}.svg`).size(11).text_color(t.muted))
        .child(div().font_semibold().text_size(14).child(label))
        .child(div().rounded(5).px(5).py(1).bg(t.raised).text_size(11).text_color(t.muted).child(String(rows.length))));
      if (open) for (const item of rows) list.child(beadRow(t,panel,item));
    }
    const read = stores.length - errors.length - loading;
    const status = stores.length ? `  ·  ${read}/${stores.length} ${stores.length === 1 ? 'store' : 'stores'} read` : '';
    return v_flex().id('bead-view').size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .child(header)
      .child(div().flex_1().min_h(0).relative().child(list).child(Scrollbar.vertical('bead-list').absolute().inset_0()))
      .child(note(`Read only${status}`,t.dim).text_size(11));
  }
}
