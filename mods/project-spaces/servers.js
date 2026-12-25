import { div } from 'gpui-kit';
import { h_flex, v_flex, Scrollbar } from 'gpui-base';
import { appHome, checking, exec, home, layout, panes, run, spaces, terminals, theme, window } from 'herdr';
import { Poll, readServers, scope, url } from './server-model.js';

function current() {
  if (checking() || !window()?.visible) return null;
  return scope(layout(), true, spaces().find(s => s.active), panes(), terminals());
}

const clean = value => value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').trim();
const note = (message, color) => div().flex_none().px(12).py(8).text_size(12).text_color(color).whitespace_normal().child(message);

function server(t, row, id, key) {
  const name = clean(row.name), label = clean(row.detail ?? row.project);
  const title = div().id(id).flex_1().min_w(0).truncate().font_medium().child(name);
  if (row.term) {
    const {label:terminal, address} = row.term;
    const hint = `Focus ${clean(terminal)}${terminal === address ? '' : ` · ${address}`}`;
    title.role('button').accessibility_label(`${name}: ${hint}`).tooltip(hint).cursor_pointer()
      .hover(s => s.text_color(t.accent)).on_click(() => {
        if (current()?.key === key) run('pane.focus', {pane:row.term.pane});
      });
  }
  const ports = h_flex().flex_wrap().gap(6).items_center();
  for (const port of row.ports ?? [row]) {
    const link = url(port);
    const chip = div().id(`${id}-${port.port}`).px(5).py(2).rounded(4).text_size(12).bg(t.raised)
      .text_color(link ? t.accent : t.muted).child(`:${port.port}${link ? ' ↗' : ''}`);
    if (link) chip.role('button').accessibility_label(`Open ${link}`).tooltip(link).cursor_pointer()
      .hover(s => s.bg(t.hover)).on_click((_event,cx) => { if (current()?.key === key) cx.open_url(link); });
    ports.child(chip);
  }
  if (!row.ports?.length && !row.term) ports.child(note('No published TCP port', t.dim));
  return v_flex().flex_none().px(12).py(8).gap(5).border_b(1).border_color(t.border)
    .child(h_flex().items_center().gap(6).child(div().text_color(t.ansi2).text_size(10).child('●')).child(title)
      .child(div().text_size(11).text_color(t.muted).child(row.term ? 'Listening' : 'Running')))
    .child(h_flex().flex_wrap().gap(6).items_center().child(div().min_w(0).flex_1().truncate().text_size(12).text_color(t.muted).child(label)).child(ports));
}

export default class Servers {
  init() {
    this.model = new Poll(current, view => readServers(view, exec, home(), appHome()));
  }

  refresh(cx) {
    if (this.model.busy) return;
    cx.spawn(async cx => {
      await this.model.refresh();
      cx.notify();
    });
  }

  close() {
    this.timer?.cancel();
    this.timer = null;
    this.model.key = null;
    this.model.data = null;
  }

  render(cx) {
    const view = current(), t = theme();
    if (!view?.key) {
      this.close();
      return note(view?.remote ? 'Servers are local only · remote Space' : 'Open a local Space to see servers.', t.muted);
    }
    if (!this.timer) this.timer = cx.timer.every(10000, cx => {
      if (!current()?.key) return this.close();
      this.refresh(cx);
    });
    const changed = this.model.key !== view.key;
    if (changed) this.refresh(cx);
    const data = changed ? null : this.model.data;
    return this.panel(t, data, view.key);
  }

  panel(t, data, key) {
    const page = v_flex().id('servers-view').size_full().min_h(0).overflow_hidden().text_size(13).text_color(t.foreground)
      .child(h_flex().h(40).flex_none().px(12).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().font_semibold().text_size(14).child('Servers'))
        .child(div().id('servers-refresh').role('button').accessibility_label('Refresh servers').tooltip('Refresh servers')
          .cursor_pointer().px(6).text_size(16).text_color(t.muted).hover(s => s.text_color(t.foreground))
          .on_click((_event,cx) => this.refresh(cx)).child('↻')));
    if (!data) return page.child(note('Checking local servers…',t.dim));
    const body = v_flex().id('server-list').absolute().inset_0().overflow_y_scroll();
    for (const message of data.errors) body.child(note(message,t.ansi3));
    if (!data.errors.length && !data.native.length && !data.compose.length) body.child(note('No servers running in this Space.',t.muted));
    for (const [label,rows] of [['Development',data.native],['Docker Compose',data.compose]]) {
      if (!rows.length) continue;
      body.child(note(`${label} · ${rows.length}`,t.muted));
      rows.forEach((row,i) => body.child(server(t,row,`server-${label}-${i}`,key)));
    }
    return page.child(div().flex_1().min_h(0).relative().child(body).child(Scrollbar.vertical('server-list').absolute().inset_0()));
  }
}
