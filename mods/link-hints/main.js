import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { focused, settings, hc, props, closeOverlay, theme, notify } from "herdr";
import { ALPHABET, ROW_HEIGHT, extractLinks, labelLinks, pageRows } from "./links.js";

const MONO = "JetBrains Mono";

async function readLinks(terminal) {
  // Screen only: a history read can send scroll input to a full-screen program.
  const { code, stdout } = await hc(["read", "--json", "--lines", "0", terminal]);
  if (code !== 0) throw new Error("Could not read this terminal. Close and try again.");
  return labelLinks(extractLinks(JSON.parse(stdout).text));
}

export default class LinkHints extends View {
  init(_props, cx) {
    // Note the terminal, including a peek, before taking its keyboard focus.
    const target = focused();
    const terminal = target?.shown ?? target?.terminal ?? target?.agent;
    this.links = [];
    this.prefix = "";
    this.at = 0;
    this.message = terminal ? "Reading links…" : "Focus a terminal first.";
    this.handle = cx.focus_handle();
    this.handle.focus();
    if (!terminal) return;
    cx.spawn(async cx => {
      try {
        this.links = await readLinks(terminal);
        this.message = this.links.length ? "" : "No links on this screen.";
      } catch (error) {
        this.message = error?.message ?? "Could not read this terminal.";
      }
      cx.notify();
    });
  }

  dismiss() {
    closeOverlay(props().overlay);
  }

  rows() {
    return this.links.filter(link => link.hint.startsWith(this.prefix));
  }

  activate(link, copy, cx) {
    if (!link) return;
    if (copy) {
      cx.write_to_clipboard(link.url);
      notify({ title: "Link copied", body: link.url });
    } else {
      cx.open_url(link.url);
    }
    this.dismiss();
  }

  key(event, cx) {
    // Nothing typed here may reach the terminal underneath.
    cx.stop_propagation();
    const { key, modifiers: m } = event;
    if (key === "escape" || event.keystroke.toLowerCase() === "ctrl-c") return this.dismiss();
    if (event.is_held && !["up", "down"].includes(key)) return;
    if (m.control || m.alt || m.platform || m.function) return;
    const rows = this.rows();
    if (key === "enter" || key === "return") return this.activate(rows[this.at], m.shift, cx);
    if (key === "backspace") {
      this.prefix = this.prefix.slice(0, -1);
      this.at = 0;
    } else if (["up", "down", "tab"].includes(key)) {
      const step = key === "up" || (key === "tab" && m.shift) ? -1 : 1;
      if (rows.length) this.at = (this.at + step + rows.length) % rows.length;
    } else {
      const typed = event.key_char ?? key, letter = typed.toLowerCase();
      if (letter.length !== 1 || !ALPHABET.includes(letter)) return;
      const next = this.prefix + letter, matches = rows.filter(link => link.hint.startsWith(next));
      if (!matches.length) return;
      if (matches[0].hint === next) return this.activate(matches[0], m.shift || typed !== letter, cx);
      this.prefix = next;
      this.at = 0;
    }
    cx.notify();
  }

  row(t, link, selected) {
    return h_flex().id(`link-${link.hint}`).h(ROW_HEIGHT).flex_none().px(6).gap(8).items_center().rounded(4)
      .bg(selected ? t.selected : t.popover).cursor_pointer().hover(s => s.bg(t.hover))
      .on_click((event, cx) => { cx.stop_propagation(); this.activate(link, event.modifiers.shift, cx); })
      .child(div().w(28).flex_none().font_family(MONO).font_semibold().text_color(t.accent)
        .child(link.hint.toUpperCase()))
      .child(div().flex_1().min_w(0).truncate().tooltip(link.url).child(link.url));
  }

  render() {
    const t = theme(), rows = this.rows();
    const height = window.viewport_size().height / (Number(settings().zoom) || 1);
    const { start, visible } = pageRows(rows, this.at, height);
    const count = visible.length < rows.length ? `${this.at + 1} / ${rows.length}` : `${rows.length}`;
    const panel = v_flex().id("link-hints-panel").absolute().right(16).bottom(16).w(480).max_w("95%")
      .p(10).gap(6).rounded(8).border(1).border_color(t.border).bg(t.popover).text_color(t.foreground).text_size(12)
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .child(h_flex().items_center().gap(8)
        .child(div().font_semibold().child("Links"))
        .when(Boolean(this.prefix), el => el.child(div().px(5).rounded(3).bg(t.input).text_color(t.accent)
          .font_family(MONO).child(this.prefix.toUpperCase())))
        .child(div().flex_1())
        .when(!this.message, el => el.child(div().text_size(10.5).text_color(t.muted).child(count))))
      .when(Boolean(this.message), el => el.child(div().py(8).text_color(t.muted).child(this.message)))
      .child(v_flex().gap(2).children(visible.map((link, i) => this.row(t, link, start + i === this.at))))
      .child(div().border_t(1).border_color(t.border).pt(6).text_size(10.5).text_color(t.muted)
        .child("Letter or Enter opens · Shift copies · Esc closes"));
    return div().id("link-hints").relative().size_full().track_focus(this.handle)
      .on_key_down((event, cx) => this.key(event, cx))
      .on_mouse_down("left", (_event, cx) => { cx.stop_propagation(); this.dismiss(); })
      .child(panel);
  }
}
