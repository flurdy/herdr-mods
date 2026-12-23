import { View, div, svg } from 'gpui-kit';
import { h_flex, v_flex, v_virtual_list, Scrollbar } from 'gpui-base';
import { appHome, checking, exec, focused, layout, settings, shared, spaces, theme, window } from 'herdr';
import { Panel, beadSections, scope, sections } from './model.js';

function current() {
  if (checking()) return null;
  const context = scope(layout(), window()?.visible, spaces().find(s => s.active), focused());
  if (context) context.beads = localStorage.getItem(`beads:${context.key}`) === '1';
  return context;
}

async function read(job) {
  const budget = job.deadline - Date.now();
  if (budget <= 0) return {error:'Refresh timed out'};
  const beads = job.action === 'stores' || job.action === 'issues';
  const script = `${appHome()}/mods/workspace-changes/${beads ? 'beads' : 'workspace_git'}.py`;
  try {
    const result = await exec('python3', ['-IB', script, job.action, JSON.stringify(job.args), String(budget)],
      {timeout: Math.min(8000, budget + 1000)});
    if (!result.code) return JSON.parse(result.stdout);
  } catch { /* Do not display command arguments or subprocess output. */ }
  return {error:`Reader unavailable · check Python 3.10+ and ${beads ? 'bd' : 'Git'}`};
}

const label = text => text.replace(/[\u0000-\u001f\u007f]/g, '�');
const note = (text, color) => div().flex_none().px(10).py(6).text_size(12).text_color(color).child(text);
const chevron = (open, t) => svg(`mods/workspace-chrome/chevron-${open ? 'down' : 'right'}.svg`)
  .size(11).flex_none().text_color(t.dim);

function detail(t, preview) {
  const {repo, file, commit, serial, lines = []} = preview;
  const id = `patch-${serial}`;
  const title = `${label(repo.name)} · ${commit ? commit.sha.slice(0, 8) : file.group} / ${label(file.path)}`;
  const width = lines.reduce((max, line) => Math.max(max, line.replace(/\t/g,'    ').length * 8 + 28), 280);
  const message = preview.loading ? 'Loading…' : preview.error || (!lines.length ? 'No text changes' : '');
  return v_flex().flex_1().min_h(0).border_t(1).border_color(t.border)
    .child(h_flex().h(32).flex_none().px(10).gap(6).items_center()
      .child(div().flex_1().min_w(0).truncate().tooltip(commit ? `${title}\n${label(commit.subject)}` : title)
        .font_medium().text_size(12).child(title))
      .when(preview.limited, el => el.child(div().text_size(11).text_color(t.blocked).child('Truncated')))
      .child(div().id('close-patch').px(6).cursor_pointer().accessibility_label('Close preview')
        .on_click((_,cx) => { preview.close(); cx.notify(); }).child('×')))
    .when(Boolean(message), el => el.child(note(message, preview.error ? t.ansi1 : t.dim)))
    .when(lines.length > 0, el => el.child(div().relative().flex_1().min_h(0)
      .font_family(settings().font_family ?? 'JetBrains Mono').text_size(12)
      .child(div().id(`${id}-x`).size_full().overflow_x_scrollbar()
        .child(div().w_full().min_w(width).h_full().child(v_virtual_list(id, lines.length, 20, i => String(i),
          range => lines.slice(range.start, range.end).map(line => {
            const color = line.startsWith('+') ? t.ansi2 : line.startsWith('-') ? t.ansi1 : t.muted;
            return div().h(20).px(10).whitespace_nowrap().text_color(color)
              .when(line.startsWith('@@'), row => row.bg(t.raised)).child(line.replace(/\t/g,'    ') || ' ');
          })).size_full())))
      .child(Scrollbar.vertical(id).viewport_from_layout().absolute().inset_0())));
}

function beadView(t, p, header, folded) {
  const list = v_flex().id('bead-list').absolute().inset_0().overflow_y_scroll().p(6);
  const loading = p.stores.some(s => s.loading);
  const errors = p.stores.filter(s => s.error);
  if (p.message) list.child(note(p.message, t.muted));
  else if (!p.stores.length || loading) list.child(note('Reading Beads…', t.dim));
  for (const store of errors) list.child(note(`${label(store.name)} · ${store.error}`, t.blocked));
  const groups = beadSections(p.stores);
  if (p.stores.length && !loading && !errors.length && groups.every(g => !g.rows.length)) {
    list.child(note('No unfinished work', t.muted));
  }
  for (const {key, label:title, rows} of groups) {
    if (!rows.length) continue;
    const open = !folded.has(key);
    list.child(h_flex().id(`group-${key}`).h(32).flex_none().gap(7).px(6).items_center()
      .cursor_pointer().rounded(6).hover(s => s.bg(t.hover)).role('button').accessibility_label(title)
      .on_click((_,cx) => { if (open) folded.add(key); else folded.delete(key); cx.notify(); })
      .child(chevron(open,t)).child(div().font_semibold().child(title))
      .child(div().text_size(11).text_color(t.dim).child(String(rows.length))));
    if (!open) continue;
    for (const item of rows) {
      const info = [item.store, item.id, item.until?.slice(0,10)].filter(Boolean).map(label).join('  ·  ');
      list.child(v_flex().id(JSON.stringify([key,item.store,item.id])).flex_none().px(10).py(5).gap(3)
        .tooltip(`${label(item.title)}\n${info}`).rounded(6).hover(s => s.bg(t.hover))
        .child(div().truncate().child(label(item.title)))
        .child(h_flex().gap(6).items_center().text_size(11)
          .child(div().flex_none().text_color(item.priority < 2 ? t.blocked : t.muted).child(`P${item.priority}`))
          .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(info))));
    }
  }
  const total = p.stores.length;
  const status = total ? `  ·  ${total - errors.length - p.stores.filter(s => s.loading).length}/${total} stores read` : '';
  return v_flex().id('beads').size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
    .child(header)
    .child(div().flex_1().min_h(0).relative().child(list).child(Scrollbar.vertical('bead-list').absolute().inset_0()))
    .child(note(`Read only${status}`, t.dim).text_size(11));
}

export default class WorkspaceChanges extends View {
  init(_props, cx) {
    this.panel = new Panel();
    this.folded = new Set();
    // Herdr keeps hidden copies alive. Drop queued requests even if the last
    // visible render was for this Space and a later visit has the same ID.
    if (!checking()) cx.timer.every(500, () => {
      if (this.panel.visit && !current()) this.panel.sync(null);
    });
  }

  pump(cx) {
    const p = this.panel;
    for (let job = p.next(); job; job = p.next()) {
      cx.spawn(async cx => {
        p.sync(current());
        const result = p.visit === job.visit ? await read(job) : null;
        p.sync(current());
        p.finish(job, result);
        this.pump(cx);
        cx.notify();
      });
    }
  }

  render(cx) {
    const t = theme(), p = this.panel;
    const context = current();
    const request = context && shared('project-spaces.changes');
    // An arrow click explicitly asks for Workspace, even when Focused is open.
    const requested = request && request.at !== this.openedAt && request.id === spaces().find(s => s.active)?.id
      && request.at <= Date.now() && Date.now() - request.at < 2000;
    if (requested) {
      this.openedAt = request.at;
      if (context.beads) localStorage.removeItem(`beads:${context.key}`);
      context.beads = p.focused = false;
    }
    p.sync(context, Boolean(requested));
    this.pump(cx);
    const button = (key, text, selected, click, disabled = false) => h_flex().id(key).h(26).px(6).rounded(6).items_center()
      .role('button').accessibility_label(text).disabled(disabled)
      .when(!disabled, el => el.cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_,cx) => { click(); cx.notify(); }))
      .when(selected, el => el.bg(t.selected)).text_size(12)
      .text_color(disabled ? t.dim : selected ? t.foreground : t.muted).child(text);
    const mode = name => {
      if (!context || context.key !== current()?.key) return;
      if (name === 'beads') localStorage.setItem(`beads:${context.key}`, '1');
      else if (context.beads) localStorage.removeItem(`beads:${context.key}`);
      p.focused = name === 'focused';
      p.sync(current(), true);
    };
    const beads = context?.beads;
    const isFocus = !beads && (p.focused || p.visit?.workspace === false);
    const header = h_flex().h(40).px(8).flex_none().gap(2).items_center().border_b(1).border_color(t.border)
      .child(div().id('workspace-hint').tooltip(p.workspaceHint)
        .child(button('workspace', 'Workspace', !beads && !isFocus && !p.workspaceDisabled, () => mode('workspace'), p.workspaceDisabled)
          .accessibility_label(`Workspace: ${p.workspaceHint}`)))
      .child(button('focused', 'Focused', isFocus, () => mode('focused')))
      .child(button('show-beads', 'Beads', beads, () => mode('beads')))
      .child(div().flex_1())
      .child(button('refresh', p.active ? '…' : '↻', false, () => p.sync(current(), true), p.active > 0)
        .text_size(16).tooltip('Refresh').accessibility_label('Refresh'));
    if (beads) return beadView(t, p, header, this.folded);
    const list = v_flex().id('checkouts').absolute().inset_0().overflow_y_scroll().p(6);
    const {root, visible, clean} = sections(p.repos, isFocus ? null : p.visit?.anchor);
    const divider = () => list.child(div().flex_none().h(1).mx(6).my(4).bg(t.border));
    const fold = (key, title, open, click, {isRoot, subject, branch} = {}) => h_flex().id(key)
      .flex_none().h(branch ? 44 : 32).px(6).gap(7).items_center().rounded(6).role('button')
      .accessibility_label(isRoot ? `${title}, workspace root` : branch ? `${title}, ${branch}` : title)
      .cursor_pointer().hover(s => s.bg(t.hover))
      .on_click((_,cx) => { click(); cx.notify(); }).child(chevron(open,t))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().min_w(0).items_center().gap(6)
          .child(div().min_w(0).truncate().when(subject, el => el.font_semibold())
            .when(!subject, el => el.font_medium()).child(title))
          .when(isRoot, el => el.child(div().flex_none().rounded(4).px(4).py(1).bg(t.raised)
            .text_size(10).font_semibold().text_color(t.muted).child('ROOT'))))
        .when(Boolean(branch), el => el.child(div().truncate().text_ellipsis_middle()
          .text_size(11).text_color(t.muted).child(branch))));
    const addFile = (repo, file, commit) => {
      const {mark, group, path} = file;
      const active = p.preview?.repo === repo && p.preview.file === file;
      const color = commit ? t.dim : 'D!'.includes(mark) ? t.ansi1 : 'A?'.includes(mark) ? t.ansi2 : t.blocked;
      const change = {A:'Added', M:'Modified', D:'Deleted', T:'Type changed'}[mark] ?? 'Changed';
      const hint = commit ? `${change} in this commit · ${commit.sha.slice(0,8)}\n${label(path)}` : label(path);
      const id = JSON.stringify([`repo-${repo.root}`, commit?.sha ?? group, path]);
      list.child(h_flex().id(id).h(26).flex_none().items_center().pl(commit ? 42 : 26).pr(6).gap(6)
        .rounded(5).cursor_pointer().tooltip(hint).accessibility_label(hint)
        .hover(s => s.bg(t.hover)).when(active, el => el.bg(t.selected))
        .on_click((_,cx) => { p.pick(repo, file, commit); cx.notify(); })
        .child(div().w(14).flex_none().text_size(11).text_color(color).child(mark))
        .child(div().flex_1().min_w(0).truncate().text_ellipsis_middle().text_size(12)
          .when(Boolean(commit) && !active, el => el.text_color(t.muted)).child(label(path))));
    };
    const addRepo = (r, worktree = false) => {
      if (r.error || r.loading) {
        list.child(note(`${label(r.name)}${r === root ? ' · ROOT' : ''} · ${r.error || 'Reading…'}`, r.error ? t.ansi1 : t.dim));
        return;
      }
      const key = `repo-${r.root}`;
      const tracking = r.ahead == null ? (r.upstream ? 'upstream ?' : 'no upstream')
        : [r.ahead && `↑${r.ahead}`, r.behind && `↓${r.behind}`].filter(Boolean).join(' ');
      const branch = label(r.branch);
      list.child(fold(key, label(r.name), r.open, () => p.toggle(r), {isRoot:r === root, branch:worktree ? branch : null})
        .tooltip(`${r.root}\n${r.branch} · ${r.upstream || 'no upstream'} · local refs`)
        .when(!worktree, el => el.child(div().min_w(0).max_w(86).truncate().text_size(11).text_color(t.dim).child(branch)))
        .when(r.count > 0, el => el.child(div().flex_none().text_color(r.conflicts ? t.ansi1 : t.blocked)
          .child(`${r.conflicts ? '! ' : ''}${r.count} ${r.count === 1 ? 'file' : 'files'}`)))
        .when(Boolean(tracking), el => el.child(div().flex_none().text_size(r.ahead == null ? 10 : 11.5)
          .text_color(r.ahead == null ? t.dim : r.ahead ? t.ansi2 : t.muted).child(tracking))));
      if (!r.open) return;
      if (!r.count) list.child(note('✓ No uncommitted changes', t.dim).pl(24));
      for (const group of ['Conflict','Staged','Unstaged','Untracked']) {
        const items = r.files.filter(f => f.group === group);
        if (!items.length) continue;
        list.child(div().flex_none().pl(24).py(4).text_size(11).font_semibold().text_color(t.muted).child(group));
        for (const file of items) addFile(r, file);
      }
      if (r.limited) list.child(note('File list truncated', t.blocked));
      if (!r.ahead) return;
      list.child(div().flex_none().pl(24).py(5).text_size(12).font_semibold().text_color(t.ansi2)
        .tooltip(`Compared with ${r.upstream} as of the last fetch`)
        .child(`↑ ${r.ahead} ${r.ahead === 1 ? 'commit' : 'commits'} to push`));
      const outgoing = r.outgoing;
      if (outgoing?.loading) list.child(note('Reading commits…', t.dim).pl(26));
      if (outgoing?.error) list.child(note(outgoing.error, t.ansi1));
      if (!outgoing?.commits) return;
      for (const commit of outgoing.commits) {
        const subject = label(commit.subject);
        list.child(fold(`${key}-${commit.sha}`, subject, commit.open, () => p.toggleCommit(r, commit), {subject:true})
          .pl(24).h(28).text_size(12).tooltip(`${subject}\n${commit.sha}`));
        if (!commit.open) continue;
        const details = commit.details;
        if (details.loading) list.child(note('Reading files…', t.dim).pl(42));
        if (details.error) list.child(note(details.error, t.ansi1));
        if (details.files?.length === 0) list.child(note('No file changes', t.dim).pl(42));
        for (const file of details.files ?? []) addFile(r, file, commit);
        if (details.limited) list.child(note('File list truncated', t.blocked));
      }
      if (outgoing.limited) list.child(note(`Showing the latest ${outgoing.commits.length} commits`, t.dim));
    };
    if (p.message) list.child(note(p.message, t.muted));
    else if (!p.repos.length && p.active) list.child(note('Reading checkouts…', t.dim));
    if (root) {
      addRepo(root);
      if (visible.length || clean.length) divider();
    }
    for (const repo of visible) addRepo(repo);
    if (clean.length) {
      list.child(fold('clean', `Clean · in sync (${clean.length})`, p.showClean, () => { p.showClean = !p.showClean; }));
      if (p.showClean) for (const repo of clean) addRepo(repo);
    }
    if (p.repos.some(r => r.common) && !p.repos.some(r => r.loading)) {
      if (root) divider();
      list.child(fold('trees', 'Other worktrees', p.showTrees, () => p.toggleTrees()));
      if (p.showTrees) {
        for (const tree of p.trees) addRepo(tree, true);
        if (!p.trees.length) list.child(note(p.active ? 'Reading…' : 'No other worktrees', t.dim));
      }
    }
    return v_flex().id('workspace-changes').size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .child(header)
      .child(div().flex_1().min_h(0).relative().child(list).child(Scrollbar.vertical('checkouts').absolute().inset_0()))
      .when(Boolean(p.preview), el => el.child(detail(t, {...p.preview,close:() => p.pick(null)})))
      .child(div().flex_none().px(12).py(6).text_size(11).text_color(t.dim).child('Read only  ·  ↑ ↓ cached upstream'));
  }
}
