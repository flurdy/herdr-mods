import { div, svg } from 'gpui-kit';
import { settings } from 'herdr';
import { h_flex, v_flex, Scrollbar, ScrollHandle } from 'gpui-base';
import { beadSections } from './model.js';

const plain = text => text.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ');
const note = (text, color) => div().flex_none().px(10).py(6).text_size(12).text_color(color).child(text);

const beadId = (t, id) => div().font_family(settings().font_family ?? 'JetBrains Mono')
  .text_size(11.5).text_color(t.accent).truncate().child(plain(id));

function beadRow(t, panel, item, striped) {
  const selected = panel.expanded?.key === item.key;
  const meta = [item.store, item.machines?.join(' / '), item.until?.slice(0,10)].filter(Boolean).join('  ·  ');
  const title = plain(item.title).replace(/\s+/g, ' ');
  const hint = `${title}\n${plain(meta)}  ·  ${plain(item.id)}`;
  const priority = [t.ansi1, t.blocked, t.accent, t.muted, t.dim][item.priority] ?? t.muted;
  return v_flex().id(item.key).w_full().flex_none().pl(selected ? 8 : 11).pr(11).py(6).gap(3).rounded(5)
    .role('button').accessibility_label(hint).tooltip(hint).cursor_pointer()
    .when(selected, el => el.bg(t.selected).border_l(3).border_color(t.accent))
    .when(!selected, el => el.when(striped, row => row.bg(t.foreground.slice(0,7) + '09')).hover(s => s.bg(t.hover)))
    .on_click((_,cx) => { panel.toggleBead(item); cx.notify(); })
    .child(div().w_full().whitespace_normal().line_height('18px').max_h(36).overflow_hidden().child(title))
    .child(h_flex().gap(8).items_center().text_size(11)
      .child(div().flex_none().font_medium().text_color(priority).child(`P${item.priority}`))
      .child(beadId(t,item.id).max_w('55%'))
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(plain(meta))));
}

const words = value => plain(value || '').replace(/_/g,' ').replace(/^./, c => c.toUpperCase());

function inspector(t, panel) {
  const detail = panel.expanded, {item} = detail;
  const id = `bead-detail-${detail.serial}`;
  const button = (key, title, text, click) => div().id(key).px(7).py(4).rounded(5).flex_none()
    .role('button').accessibility_label(title).tooltip(title).text_color(t.muted).hover(s => s.bg(t.hover))
    .cursor_pointer().on_click((_,cx) => { click(cx); cx.notify(); }).child(text);
  const header = h_flex().h(34).flex_none().items_center().px(10).gap(4)
    .child(beadId(t,item.id).flex_1().min_w(0).text_size(13).tooltip(plain(item.id)))
    .child(button('copy-bead','Copy ID',detail.copied ? 'Copied' : 'Copy ID',cx => {
      cx.write_to_clipboard(item.id);
      detail.copied = true;
      cx.timer.after(1300, cx => { detail.copied = false; cx.notify(); });
    }))
    .child(button('close-bead','Close details','×',() => panel.toggleBead(null)).text_size(16));
  const body = v_flex().id(id).absolute().inset_0().overflow_y_scroll().px(12).pb(10).gap(6);
  const paragraph = text => div().w_full().flex_none().whitespace_normal().line_height('18px').child(plain(text));
  const field = (name, value) => {
    if (!value) return;
    body.child(h_flex().flex_none().gap(6).items_start()
      .child(div().w(66).flex_none().text_color(t.muted).child(name))
      .child(div().flex_1().min_w(0).whitespace_normal().child(plain(value))));
  };
  const fold = (key, name, open, toggle) => h_flex().id(key).flex_none().h(30).gap(6).items_center()
    .role('button').accessibility_label(name).cursor_pointer().hover(s => s.bg(t.hover))
    .on_click((_,cx) => { toggle(); cx.notify(); })
    .child(svg(`mods/workspace-changes/chevron-${open ? 'down' : 'right'}.svg`).size(11).text_color(t.muted))
    .child(div().font_semibold().child(name));
  const state = detail.status && detail.status !== 'open' ? words(detail.status) : item.group;
  body.child(paragraph(item.title).font_semibold().text_size(13))
    .child(paragraph([`P${item.priority}`, words(detail.type), state, item.store].filter(Boolean).join('  ·  ')).text_color(t.muted));
  if (detail.loading || detail.error) {
    body.child(note(detail.error || 'Reading…',detail.error ? t.blocked : t.muted));
  } else {
    if (detail.labels?.length) body.child(h_flex().w_full().flex_none().flex_wrap().gap(4).items_center()
      .child(div().w(68).text_color(t.muted).child('Labels'))
      .children(detail.labels.map(label => div().rounded(5).bg(t.raised).px(6).py(2).max_w('100%')
        .text_size(11).truncate().tooltip(plain(label)).child(plain(label)))));
    field('Machine', item.machines?.join(' / '));
    field('Created',detail.created);
    field('Updated',detail.updated);
    field('Deferred',detail.deferred);
    field('Due',detail.due);
    body.child(div().flex_none().mt(5).pt(8).border_t(1).border_color(t.border).font_semibold().child('Description'))
      .child(paragraph(detail.description || 'No description'));
    if (detail.acceptance) {
      body.child(fold('criteria','Acceptance criteria',detail.showCriteria,() => { detail.showCriteria = !detail.showCriteria; }));
      if (detail.showCriteria) body.child(paragraph(detail.acceptance));
    }
    if (detail.commentCount) {
      body.child(fold('comments',`Comments · ${detail.commentCount}`,!detail.hideComments,() => { detail.hideComments = !detail.hideComments; }));
      if (!detail.hideComments) {
        if (detail.comments.length < detail.commentCount) body.child(note(`Showing ${detail.comments.length} of ${detail.commentCount}`,t.muted));
        for (const comment of detail.comments) {
          body.child(paragraph([comment.author,comment.date].filter(Boolean).join('  ·  '))
            .pt(7).border_t(1).border_color(t.border).text_size(11).text_color(t.muted))
            .child(paragraph(comment.text || 'Empty comment'));
        }
      }
    }
  }
  return v_flex().id('bead-inspector').h('40%').min_h(0).flex_none().text_size(12)
    .border_t(1).border_color(t.border).child(header)
    .child(div().relative().flex_1().min_h(0).child(body).child(Scrollbar.vertical(id).absolute().inset_0()));
}

export class BeadView {
  constructor() {
    this.scroll = ScrollHandle.new();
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
      list.push(note(title,t.muted).font_medium());
      list.push(h_flex().w_full().flex_none().flex_wrap().px(6).gap(3)
        .children(['', ...Array.from(options).sort()].map(value => button(`pick-${key}-${value}`,
          plain(value || 'All'), (this.filter[key] || '') === value, () => choose(value)))));
    }
    list.push(note('A machine also includes work with no machine restriction.',t.dim).text_size(11));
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
    const list = [];
    if (this.filtering) this.choices(list,panel,button,t);
    if (filtered) list.push(h_flex().flex_none().items_center().pl(10)
      .child(div().flex_1().min_w(0).truncate().text_color(t.accent).text_size(12)
        .child(plain([repo,machine].filter(Boolean).join('  ·  '))))
      .child(button('clear','Clear',false,() => { this.filter = {}; panel.toggleBead(null); })));
    const {stores,message} = panel;
    const loading = stores.filter(s => s.loading).length;
    const errors = stores.filter(s => s.error);
    if (message) list.push(note(message,t.muted));
    else if (!stores.length || loading) list.push(note('Reading Beads…',t.dim));
    for (const store of errors) list.push(note(`${plain(store.name)} · ${store.error}`,t.blocked));
    const groups = beadSections(stores, this.filter).filter(g => g.rows.length);
    if (stores.length && !loading && !errors.length && !groups.length) {
      list.push(note(filtered ? 'No matching work' : 'No unfinished work',t.muted));
    }
    for (const {key,label,rows} of groups) {
      const open = !this.folded.has(key);
      if (groups[0].key !== key || this.filtering) list.push(div().flex_none().mx(6).my(4).h(1).bg(t.border));
      list.push(h_flex().id(`group-${key}`).h(34).flex_none().gap(8).px(6).items_center()
        .cursor_pointer().rounded(6).hover(s => s.bg(t.hover)).role('button').accessibility_label(`${label}: ${rows.length}`)
        .on_click((_,cx) => {
          if (open && panel.expanded?.item.group === label) panel.toggleBead(null);
          if (open) this.folded.add(key); else this.folded.delete(key);
          cx.notify();
        })
        .child(svg(`mods/workspace-changes/chevron-${open ? 'down' : 'right'}.svg`).size(11).text_color(t.muted))
        .child(div().font_semibold().text_size(14).child(label))
        .child(div().rounded(5).px(5).py(1).bg(t.raised).text_size(11).text_color(t.muted).child(String(rows.length))));
      if (open) rows.forEach((item,i) => {
        // The inspector shortens the list. Reveal the selection once, not on every repaint.
        if (panel.expanded?.key === item.key && this.revealed !== panel.expanded.serial) {
          this.revealed = panel.expanded.serial;
          this.scroll.scroll_to_item(list.length);
        }
        list.push(beadRow(t,panel,item,i % 2 === 1));
      });
    }
    const read = stores.length - errors.length - loading;
    const status = stores.length ? `  ·  ${read}/${stores.length} ${stores.length === 1 ? 'store' : 'stores'} read` : '';
    return v_flex().id('bead-view').size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .child(header)
      .child(div().flex_1().min_h(0).relative()
        .child(v_flex().id('bead-list').absolute().inset_0().overflow_y_scroll().track_scroll(this.scroll).p(6).children(list))
        .child(Scrollbar.vertical('bead-list').absolute().inset_0()))
      .when(Boolean(panel.expanded), el => el.child(inspector(t,panel)))
      .child(note(`Read only${status}`,t.dim).text_size(11));
  }
}
