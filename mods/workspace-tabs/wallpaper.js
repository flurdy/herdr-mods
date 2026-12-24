// Herdr paints the theme's background under the whole window, and no layout option can thin that coat. So the
// layout's `background` override holds the current theme's own colour with some transparency, whatever the theme.

/** `surface`: the theme's solid background, which the override leaves alone. `choice`: percent of wallpaper. */
export function tint(surface, choice) {
  const share = Number(choice);
  if (!(share > 0 && share < 100) || !/^#[0-9a-f]{6}/i.test(surface ?? "")) return null;
  return surface.slice(0, 7) + Math.round(255 * (1 - share / 100)).toString(16).padStart(2, "0");
}

/** The colour the layout should hold, null for none, or undefined when it is already right. */
export function wantedTint(root, options, theme) {
  if (!root?.options?.wallpaper) return undefined;
  const want = tint(theme.surface, options.wallpaper);
  return want === (root.colors?.background ?? null) ? undefined : want;
}

export function retint(text, color) {
  const layout = JSON.parse(text);
  const { background: _, ...colors } = layout.colors ?? {};
  if (color) colors.background = color;
  if (Object.keys(colors).length) layout.colors = colors;
  else delete layout.colors;
  return JSON.stringify(layout, null, 2) + "\n";
}
