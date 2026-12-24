import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const channels = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const over = (top, under) => {
  const alpha = top.length > 7 ? parseInt(top.slice(7), 16) / 255 : 1;
  return channels(top).map((c, i) => c * alpha + under[i] * (1 - alpha));
};
const luminance = rgb => rgb.map(v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

for (const [name, worst] of [["dark", [255, 255, 255]], ["light", [0, 0, 0]]]) {
  test(`${name} glass stays readable over the worst wallpaper`, () => {
    const theme = JSON.parse(read(`themes/workbench-glass-${name}.json`));
    const { chrome, background, muted, dim } = theme.colors;
    const sidebar = over(chrome, worst), pane = over(background, sidebar);
    assert.ok(contrast(channels(theme.foreground), pane) >= 7);
    assert.ok(contrast(channels(muted), sidebar) >= 4.5);
    assert.ok(contrast(channels(dim), sidebar) >= 3);
    // Herdr drops the alpha here for reversed text and unfocused panes, so the colour itself must be real.
    assert.equal(background.slice(0, 7), theme.background);
    assert.equal(theme.ansi.length, 16);
  });
}

test("cards that float over text stay solid", () => {
  for (const file of ["tip.js", "details.js", "list-view.js"]) {
    assert.doesNotMatch(read(`mods/t3-inbox/${file}`), /\.bg\(t\.chrome\)/);
  }
});
