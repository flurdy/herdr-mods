import { View, div } from 'gpui-kit';
import { h_flex, v_flex, Scrollbar } from 'gpui-base';
import { agents, appHome, checking, exec, focused, hc, layout, settings, setShared, shared, spaces, theme, window } from 'herdr';
import { PullRequests, SETUP, actions, scope, sendTargets, sent, states } from './model.js';

// Workspaces that may ask GitHub, by root folder. A reopened Space gets a new id but keeps its folder.
const ENABLED = 'pull-requests.enabled';
const enabledRoots = () => shared(ENABLED) ?? {};
const BUDGET = {scope:8000, mine:25000, requests:45000};

const activeSpace = () => spaces().find(s => s.active);
function current() {
  return checking() ? null : scope(layout(), window()?.visible, activeSpace(), focused());
}

async function read(action, args) {
  const budget = BUDGET[action];
  try {
    const result = await exec('python3',
      ['-IB', `${appHome()}/mods/pull-requests/prs.py`, action, JSON.stringify(args), String(budget)], {timeout:budget + 3000});
    if (!result.code) return JSON.parse(result.stdout);
  } catch { /* Do not display command arguments or subprocess output. */ }
  return {error:'Reader unavailable · check Python 3.10+'};
}

const plain = text => text.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').trim();
const note = (text, color) => div().w_full().flex_none().px(10).py(6).text_size(12).whitespace_normal().text_color(color).child(text);
const mono = () => settings().font_family ?? 'JetBrains Mono';
const time = ms => {
  const date = new Date(ms);
  return [date.getHours(), date.getMinutes()].map(n => String(n).padStart(2, '0')).join(':');
};

export default class PullRequestsView extends View {
  init(_props, cx) {
    this.model = new PullRequests({read, enabled:root => enabledRoots()[root] === true, changed:() => this.changed?.()});
    // Herdr keeps hidden copies alive: notice the panel closing, so the next opening is a fresh visit.
    if (!checking()) cx.timer.every(500, () => {
      if (this.model.visit && !current()) this.go(cx, () => this.model.sync(null));
    });
  }

  go(cx, work) {
    cx.spawn(async cx => {
      this.changed = () => cx.notify();
      await work();
      cx.notify();
    });
  }

  choose(cx, on) {
    const {root} = this.model.visit.scope;
    const {[root]:_, ...rest} = enabledRoots();
    setShared(ENABLED, on ? {...rest, [root]:true} : rest);
    this.handoff = null;
    if (on) this.go(cx, () => this.model.load());
    else this.model.forget();
  }

  // Copies the command. Sending it needs a second click on a named agent.
  hand(row, action, cx) {
    cx.write_to_clipboard(action.command);
    this.handoff = {...action, key:row.key, root:this.model.visit?.scope?.root};
    cx.notify();
  }

  send(agent, name, cx) {
    const handoff = this.handoff;
    if (handoff.sending || handoff.result) return;
    handoff.sending = true;
    cx.notify();
    cx.spawn(async cx => {
      let result = null;
      // Herdr checks the state again as it types, and types nothing unless the agent is idle.
      try { result = await hc(['send', '--json', '--if', 'idle', agent.address, handoff.command]); } catch { /* Outcome unknown. */ }
      Object.assign(handoff, {sending:false, result:sent(result, name)});
      cx.notify();
    });
  }

  button(t, id, text, click, {hint = text, disabled = false} = {}) {
    return h_flex().id(id).h(24).px(8).flex_none().max_w('100%').rounded(6).items_center().text_size(12)
      .role('button').accessibility_label(hint).tooltip(hint).disabled(disabled)
      .bg(t.raised).border(1).border_color(t.border).text_color(disabled ? t.dim : t.foreground)
      .on_mouse_down('left', (_event, cx) => cx.stop_propagation())
      .when(!disabled, el => el.cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_event, cx) => { cx.stop_propagation(); click(cx); cx.notify(); }))
      .child(div().min_w(0).truncate().child(text));
  }

  row(t, item, striped) {
    const tones = {good:t.ansi2, busy:t.ansi3, bad:t.ansi1, quiet:t.muted};
    const title = plain(item.title).replace(/\s+/g, ' '), status = states(item), offered = actions(item);
    const name = `${item.repo.split('/')[1]}#${item.number}`;
    const hint = `Open ${item.host === 'github.com' ? '' : item.host + '/'}${item.repo}#${item.number} in the browser\n${title}`;
    return v_flex().id(item.key).w_full().flex_none().px(10).py(7).gap(4).rounded(5).role('button')
      .accessibility_label(`${hint}\n${status.map(s => s.text).join(', ')}`).cursor_pointer()
      .when(striped, el => el.bg(t.foreground.slice(0, 7) + '09')).hover(s => s.bg(t.hover))
      .on_click((_event, cx) => cx.open_url(item.url))
      .child(div().id(`${item.key}-title`).w_full().whitespace_normal().line_height('18px').max_h(36).overflow_hidden().tooltip(hint).child(title))
      .child(h_flex().w_full().flex_wrap().gap_x(9).gap_y(2).items_center().text_size(11.5)
        .child(div().max_w('60%').truncate().font_family(mono()).text_color(t.accent).child(name))
        .when(Boolean(item.author), el => el.child(div().max_w('40%').truncate().text_color(t.muted).child(plain(item.author))))
        .children(status.map(s => div().flex_none().text_color(tones[s.tone]).child(s.text))))
      .when(offered.length > 0, el => el.child(h_flex().w_full().flex_wrap().gap(6).pt(2)
        .children(offered.map(action => this.button(t, `${item.key}-${action.label}`, action.label,
          cx => this.hand(item, action, cx), {hint:`Copy ${action.command}`})))));
  }

  section(t, body, title, list, empty) {
    body.child(h_flex().h(32).px(10).gap(8).flex_none().items_center()
      .child(div().font_semibold().text_size(14).child(title))
      .when(list?.at != null, el => el.child(div().rounded(5).px(5).py(1).bg(t.raised).text_size(11).text_color(t.muted)
        .child(String(list.rows.length)))));
    if (!list) return;
    if (list.error) body.child(note(`${list.error}${list.at ? ` · showing results from ${time(list.at)}` : ''}`, t.ansi3));
    for (const problem of list.problems ?? []) body.child(note(plain(problem), t.ansi3));
    if (list.loading && !list.rows.length) body.child(note('Asking GitHub…', t.dim));
    // A partial or failed read must not look like an empty list.
    else if (!list.rows.length && !list.error && !list.problems?.length) body.child(note(empty, t.muted));
    list.rows.forEach((item, i) => body.child(this.row(t, item, i % 2 === 1)));
  }

  handover(t) {
    const {command, send, note:hint, sending, result} = this.handoff;
    const targets = send && !result ? sendTargets(agents(), activeSpace()?.id) : [];
    const box = v_flex().id('handover').flex_none().px(10).py(8).gap(7).border_t(1).border_color(t.border).text_size(12)
      .child(h_flex().w_full().gap(6).items_center()
        .child(div().flex_none().text_color(t.muted).child('Copied'))
        .child(div().flex_1())
        .child(div().id('close-handover').px(6).cursor_pointer().role('button').accessibility_label('Close')
          .on_click((_event, cx) => { this.handoff = null; cx.notify(); }).child('×')))
      .child(div().w_full().whitespace_normal().font_family(mono()).text_color(t.accent).child(command));
    if (hint) box.child(div().w_full().whitespace_normal().text_color(t.muted).child(plain(hint)));
    if (!send) return box;
    if (result || sending) return box.child(div().w_full().whitespace_normal().text_color(t.muted).child(result ?? 'Sending…'));
    if (!targets.length) return box.child(div().w_full().whitespace_normal().text_color(t.muted)
      .child('No idle agent in this Space to send it to.'));
    return box.child(div().text_color(t.muted).child('Or send it to an idle agent:'))
      .child(h_flex().w_full().flex_wrap().gap(6).children(targets.map(agent => {
        const name = plain(agent.pane_name || agent.title || agent.program.name) || agent.address;
        return this.button(t, `send-${agent.address}`, name, cx => this.send(agent, name, cx),
          {hint:`Type ${command} into ${agent.program.name} · ${name} and press Enter`});
      })));
  }

  render(cx) {
    const t = theme(), model = this.model, context = current();
    if (!context && !checking()) return note(activeSpace() ? SETUP : 'Open a local Space to get started.', t.muted);
    if (context && (context.key !== model.visit?.key || context.cwd !== model.visit.cwd)) this.go(cx, () => model.sync(context));
    const found = context && context.key === model.visit?.key ? model.visit.scope : null;
    const on = Boolean(found?.root && enabledRoots()[found.root] === true);
    if (this.handoff && this.handoff.root !== found?.root) this.handoff = null;
    const lists = on ? model.lists : null;
    const page = v_flex().id('pull-requests').size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .child(h_flex().h(40).px(12).gap(6).flex_none().items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().text_size(14).child('Pull requests'))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(plain(found?.name ?? '')))
        .when(on, el => el.child(div().id('refresh').px(6).text_size(16).role('button').accessibility_label('Refresh').tooltip('Refresh')
          .text_color(model.busy ? t.dim : t.muted).disabled(model.busy)
          .when(!model.busy, b => b.cursor_pointer().on_click((_event, cx) => this.go(cx, () => model.refresh())))
          .child(model.busy ? '…' : '↻'))));
    if (context?.remote) return page.child(note('Pull requests are local only · remote Space', t.muted));
    if (!found) return page.child(note('Finding this Space’s repositories…', t.dim));
    if (found.error) return page.child(note(found.error, t.ansi3));
    if (!found.repos.length) return page.child(note('No GitHub repositories in this Space.', t.muted));
    const total = `${found.repos.length} ${found.repos.length === 1 ? 'repository' : 'repositories'}`;
    if (!on) {
      return page.child(v_flex().p(12).gap(10).items_start()
        .child(div().w_full().whitespace_normal().line_height('19px').child(`See your open pull requests and review requests for ${plain(found.name)}.`))
        .child(div().w_full().whitespace_normal().text_size(12).line_height('18px').text_color(t.muted)
          .child(`Off for now. When on, opening or refreshing this panel asks GitHub about ${total}. It never checks in the background or changes a pull request.`))
        .child(this.button(t, 'turn-on', 'Turn on', cx => this.choose(cx, true))));
    }
    const body = v_flex().id('pr-list').absolute().inset_0().overflow_y_scroll().p(6);
    for (const problem of found.problems) body.child(note(plain(problem), t.ansi3));
    this.section(t, body, 'My open PRs', lists?.mine, 'You have no open PRs here.');
    body.child(div().flex_none().h(1).mx(6).my(6).bg(t.border));
    this.section(t, body, 'Waiting for my review', lists?.requests, 'Nobody is waiting for your review.');
    const at = Math.min(lists?.mine.at ?? Infinity, lists?.requests.at ?? Infinity);
    return page.child(div().flex_1().min_h(0).relative().child(body).child(Scrollbar.vertical('pr-list').absolute().inset_0()))
      .when(Boolean(this.handoff), el => el.child(this.handover(t)))
      .child(h_flex().flex_none().px(12).py(6).gap(6).text_size(11).text_color(t.dim)
        .child(div().flex_1().min_w(0).truncate().child([total, Number.isFinite(at) && `read at ${time(at)}`].filter(Boolean).join('  ·  ')))
        .child(div().id('turn-off').cursor_pointer().role('button').accessibility_label('Turn off for this workspace').hover(s => s.text_color(t.foreground))
          .on_click((_event, cx) => { this.choose(cx, false); cx.notify(); }).child('Turn off')));
  }
}
