import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { captionWidth, windowButtons } from "../mods/workspace-tabs/window-buttons.js";

const ALL = ["minimize", "maximize", "close"];
const linux = { platform: "linux", buttons: true };

test("each switch hides only its own button, in every combination", () => {
  for (let mask = 0; mask < 8; mask++) {
    const expected = ALL.filter((_, i) => mask & (1 << i));
    const options = Object.fromEntries(ALL.map(id => [`${id}_button`, expected.includes(id)]));
    assert.deepEqual(windowButtons(linux, options), expected);
  }
});

test("a layout without the switches shows all three", () => {
  assert.deepEqual(windowButtons(linux, {}), ALL);
  assert.deepEqual(windowButtons(linux, { close_button: false }), ["minimize", "maximize"]);
});

test("switches never add buttons Herdr does not draw", () => {
  const on = Object.fromEntries(ALL.map(id => [`${id}_button`, true]));
  for (const w of [null, { platform: "macos", buttons: false }]) assert.deepEqual(windowButtons(w, on), []);
});

test("width follows the buttons shown and leaves no gap for none", () => {
  // Three buttons take what the stock tab bar reserves.
  assert.equal(captionWidth(3, { size: 22, gap: 8, margin: 16 }), 3 * 22 + 2 * 8 + 16);
  assert.equal(captionWidth(3, { size: 20, gap: 4, margin: 0 }), 3 * 20 + 2 * 4);
  assert.equal(captionWidth(1, { size: 22, gap: 8, margin: 16 }), 22 + 16);
  assert.equal(captionWidth(0, { size: 22, gap: 8, margin: 16 }), 0);
});

test("the layout declares every switch, on by default", () => {
  const { options } = JSON.parse(readFileSync(new URL("../layouts/workbench.json", import.meta.url)));
  for (const id of ALL) {
    assert.equal(options[`${id}_button`].kind, "switch");
    assert.equal(options[`${id}_button`].default, true);
  }
});
