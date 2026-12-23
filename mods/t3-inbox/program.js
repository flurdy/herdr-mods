import { div, image, svg } from "gpui-kit";

// One program mark in every component, at that component's T3 size.
export function programIcon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

// A full-size card's logo in its agent's own color. A one-color glyph takes the color; a picture keeps its colors inside a
// ring of it, since a tint would flatten one on a filled backdrop (Codex) into a block. `fallback`: a glyph for no icon.
export function agentLogo(p, color, fallback) {
  const icon = p?.icon ?? fallback;
  if (!icon) return null;
  if (!p?.icon || p.tint) return svg(icon).size(22).flex_none().text_color(color);
  return div().size(24).flex_none().rounded(7).border(2).border_color(color).flex().items_center().justify_center()
    .child(image(icon).w(16).h(16).flex_none());
}
