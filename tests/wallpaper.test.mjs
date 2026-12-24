import assert from "node:assert/strict";
import test from "node:test";

import { retint, tint, wantedTint } from "../mods/workspace-tabs/wallpaper.js";

const options = value => ({ options: { wallpaper: {} }, ...value });

test("the tint is the theme's own colour, for any theme", () => {
  assert.equal(tint("#17191d", "3"), "#17191df7");
  assert.equal(tint("#17191d", "6"), "#17191df0");
  assert.equal(tint("#ffffff", "10"), "#ffffffe6");
  for (const choice of ["off", undefined, "0", "junk", "100"]) assert.equal(tint("#17191d", choice), null);
  assert.equal(tint(undefined, "6"), null);
});

test("a change is wanted only when the layout offers wallpaper and the colour differs", () => {
  const theme = { surface: "#17191d", background: "#17191d" };
  assert.equal(wantedTint({ options: {} }, { wallpaper: "6" }, theme), undefined);
  assert.equal(wantedTint(options(), { wallpaper: "off" }, theme), undefined);
  assert.equal(wantedTint(options(), { wallpaper: "6" }, theme), "#17191df0");
  assert.equal(wantedTint(options({ colors: { background: "#17191df0" } }), { wallpaper: "6" }, theme), undefined);
  // A theme change, a new amount, and off again.
  assert.equal(wantedTint(options({ colors: { background: "#17191df0" } }), { wallpaper: "6" }, { surface: "#ffffff" }), "#fffffff0");
  assert.equal(wantedTint(options({ colors: { background: "#17191df0" } }), { wallpaper: "off" }, theme), null);
});

test("only the background colour changes in the layout file", () => {
  const file = JSON.stringify({ id: "root", colors: { accent: "#ff0000" }, children: [{ veil: 0.15000000596046448 }] });
  const on = JSON.parse(retint(file, "#17191df0"));
  assert.deepEqual(on.colors, { accent: "#ff0000", background: "#17191df0" });
  assert.deepEqual(JSON.parse(retint(JSON.stringify(on), null)), JSON.parse(file));
  assert.equal("colors" in JSON.parse(retint(retint('{"id":"root"}', "#17191df0"), null)), false);
});

const luminance = rgb => rgb.map(v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const channels = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

test("the strongest amount stays readable over a white or black wallpaper", () => {
  // Herdr's graphite and paper: background, text, worst wallpaper.
  for (const [surface, text, worst] of [["#17191d", "#d2d4d9", 255], ["#ffffff", "#25272c", 0]]) {
    const alpha = parseInt(tint(surface, "10").slice(7), 16) / 255;
    const pane = channels(surface).map(c => c * alpha + worst * (1 - alpha));
    const [hi, lo] = [luminance(channels(text)), luminance(pane)].sort((a, b) => b - a);
    assert.ok((hi + 0.05) / (lo + 0.05) >= 7);
  }
});
