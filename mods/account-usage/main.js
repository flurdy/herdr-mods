import { View, div, svg } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { appHome, checking, exec, home, layout, props, readTextFile, run, theme, window } from 'herdr';
import { Usage, stale, summary, visible, windowState, compactSegments, quotaGauge } from './model.js';

// Herdr shares one module per source version. Keep only display data and the
// in-flight flag here, never a context, raw helper output or disk cache.
let usage;
const month = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const pad = n => String(n).padStart(2, '0');
function localTime(ms) {
  const date = new Date(ms);
  return `${date.getDate()} ${month[date.getMonth()]} · ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function duration(ms) {
  const mins = Math.ceil(ms / 60000), hours = Math.floor(mins / 60);
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`;
  return hours ? `${hours}h ${mins % 60}m` : `${mins}m`;
}

const text = (s, color) => div().min_w(0).truncate().text_color(color).child(s);
function metric(t, label, value) {
  return h_flex().items_center().gap(6).flex_none()
    .child(text(label,t.muted).flex_1())
    .child(text(value ?? 'Unknown',t.foreground).font_medium().max_w('60%'));
}

function segments(t, gauge, count, compact, old) {
  const bar = h_flex().flex_none().gap(2).h(compact ? 10 : 6);
  for (let i = 0; i < count; i++) {
    const block = div().h_full().rounded(compact ? 1 : 2);
    if (compact) block.w(4).flex_none();
    else block.flex_1();
    if (i < gauge.filled) block.bg(old ? t.muted : t[gauge.tone]);
    else if (compact) block.border(1).border_color(t.dim);
    else block.bg(t.border);
    bar.child(block);
  }
  return bar;
}

function gauge(t, w, now, old) {
  const {expired, value} = windowState(w, now);
  const reading = !expired && quotaGauge(w.used,5);
  const reset = expired ? 'Reset passed · refresh' : w.reset === null ? 'Reset unknown' : `Resets ${localTime(w.reset)}`;
  return v_flex().flex_none().gap(5)
    .child(metric(t,w.label,value === '—' ? 'Unknown' : `${value} used`))
    .when(Boolean(reading), el => el.child(segments(t,reading,5,false,old)))
    .child(h_flex().gap(4).text_size(11.5)
      .child(text(reset,expired ? t.ansi3 : t.dim).flex_1())
      .when(!expired && w.reset !== null, el => el.child(text(duration(w.reset - now),t.muted).flex_none())));
}

function account(t, row, now) {
  const old = stale(row,now);
  const card = v_flex().id(`usage-${row.id}`).flex_none().p(12).gap(12).rounded(9).border(1).border_color(t.border)
    .child(h_flex().gap(6).items_center()
      .child(text(row.label,t.foreground).flex_1().font_semibold().text_size(14))
      .when(row.at != null, el => el.child(text(`${old ? 'Stale' : 'Updated'} · ${localTime(row.at)}`,old ? t.ansi3 : t.dim)
        .text_size(11).flex_none())));
  if (row.loading || row.error) {
    const message = row.error ?? 'Checking…';
    return card.child(text(message,t.muted).id(`usage-status-${row.id}`).text_size(12).tooltip(message));
  }
  const data = v_flex().gap(13).when(old, el => el.opacity(0.62));
  if (row.windows) {
    if (!row.windows.length) data.child(text('No limits reported',t.muted));
    for (const w of row.windows) data.child(gauge(t,w,now,old));
    if (row.id === 'codex') data.child(metric(t,'Codex credits',row.credits));
  } else {
    data.child(metric(t,'Remaining (USD)',row.remaining).text_size(14).font_semibold())
      .child(metric(t,'Purchased',row.purchased)).child(metric(t,'Used',row.spent));
  }
  return card.child(data);
}

function reminder(t, now) {
  const width = layout()?.children?.find(n => n.id === 'sidebar')?.size?.px ?? 268;
  const rail = width < 160;
  const cells = summary(usage.rows,now,width);
  const hint = cells.flatMap(c => c.week ? [c,c.week] : [c])
    .map(c => `${c.label}${c.suffix ? ' ' + c.suffix : ''}: ${c.value}${c.stale ? ' (stale)' : ''}`).join('\n');
  const button = h_flex().id('usage-open').size_full().px(8).gap(6).items_center().justify_center()
    .border_t(1).border_color(t.border).cursor_pointer().hover(s => s.bg(t.hover))
    .role('button').accessibility_label(hint ? `Open usage: ${hint}` : 'Open usage').tooltip(hint || 'Open usage')
    .on_click(() => {
      run('layout.select',{stack:'panel-body',child:'usage'});
      run('layout.show',{id:'panel'});
    });
  if (rail || !cells.length) return button
    .child(svg('mods/account-usage/usage.svg').size(15).text_color(t.muted))
    .when(!rail, el => el.child(text(usage.error ?? (usage.busy ? 'Checking usage…' : 'Usage · open to refresh'),t.muted).text_size(12)));
  const fit = compactSegments(width,cells);
  const bar = c => {
    const count = fit[c.id];
    return segments(t,quotaGauge(c.used,count),count,true,c.stale);
  };
  const limit = c => h_flex().items_center().gap(3)
    .child(text(c.suffix,t.muted).text_size(11).flex_none()).child(bar(c));
  for (const c of cells) {
    const label = fit.short && c.label === 'OpenRouter' ? 'OR' : c.label;
    const value = fit.short ? c.compact ?? c.value : c.value;
    const line = h_flex().h(18).max_w('100%').items_center().gap(c.week ? 9 : 3);
    if (c.week) line.child(limit(c)).child(limit(c.week));
    else if (c.used !== null) line.child(bar(c));
    else line.child(text(value,c.stale || !c.compact ? t.muted : t.ansi2).text_size(13).font_medium());
    const heading = c.id === 'claude' && !c.week ? `${label} ${c.suffix}` : label;
    button.child(v_flex().flex_1().flex_grow(c.week ? 2 : 1).min_w(0).items_center().gap(1)
      .child(text((c.stale ? '~' : '') + heading,t.dim).text_size(11))
      .child(line));
  }
  return button;
}

export default class AccountUsage extends View {
  init(_props, cx) {
    usage ??= new Usage(appHome());
    this.compact = props()?.compact === true;
    if (checking()) return;
    // Each copy invalidates only its own description. A window repaint alone
    // need not rebuild either one when an asynchronous helper finishes.
    cx.timer.every(1000, cx => {
      const now = Date.now();
      const changed = this.drawn !== usage.revision || (usage.rows.length && now >= this.ageAt);
      const due = !usage.busy && now >= usage.next;
      if ((!changed && !due) || !this.shown()) return;
      if (changed) cx.notify();
      if (due) this.refresh(cx,true);
    });
  }

  shown() {
    return window()?.visible && visible(layout(),this.compact);
  }

  refresh(cx, automatic = false) {
    if (checking() || usage.busy) return;
    cx.spawn(async cx => {
      if (automatic && !this.shown()) return;
      const config = () => readTextFile(`${appHome()}/account-usage.json`);
      const task = usage.refresh(config,exec,home(),Date.now(),automatic,() => this.shown());
      cx.notify();
      await task;
      cx.notify();
    });
  }

  render() {
    const t = theme(), now = Date.now();
    this.drawn = usage.revision;
    this.ageAt = now + 30000;
    if (this.compact) return reminder(t,now);
    const refresh = h_flex().id('usage-refresh').h(26).px(8).items_center().rounded(6)
      .role('button').accessibility_label('Refresh usage').disabled(usage.busy)
      .tooltip('Check enabled accounts on this computer once')
      .when(!usage.busy, el => el.cursor_pointer().hover(s => s.bg(t.hover)).on_click((_,cx) => this.refresh(cx)))
      .child(text(usage.busy ? 'Checking…' : 'Refresh',usage.busy ? t.dim : t.accent).font_medium());
    const list = v_flex().id('usage-list').flex_1().min_h(0).overflow_y_scrollbar().p(10).gap(10);
    if (!usage.rows.length) list.child(div().px(4).py(8).text_color(t.muted)
      .child(usage.error ?? (usage.busy ? 'Checking accounts…' : 'Refresh to check limits and credits on this computer.')));
    for (const row of usage.rows) list.child(account(t,row,now));
    return v_flex().id('account-usage').size_full().min_h(0).text_size(13).text_color(t.foreground)
      .child(h_flex().h(40).px(12).flex_none().items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().font_semibold().child('Usage')).child(refresh))
      .child(list)
      .child(text(`Local accounts  ·  Local time  ·  ${usage.automatic ? 'Every 5 min' : 'Manual refresh'}`,t.dim)
        .text_size(11).flex_none().px(12).py(7));
  }
}
