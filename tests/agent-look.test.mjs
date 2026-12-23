import assert from "node:assert/strict";
import test from "node:test";
import { LOOKS, agentLooks } from "../mods/t3-inbox/agent-look.js";

const luminance = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const hue = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (d === 0) return null;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};

test("each look reads on light and dark cards", () => {
  for (const look of LOOKS) {
    assert.ok(contrast(look, "#ffffff") >= 3, `${look} on light`);
    assert.ok(contrast(look, "#18181b") >= 3, `${look} on dark`);
  }
});

test("no look uses the red, amber or green that status colors use", () => {
  for (const look of LOOKS) {
    const h = hue(look);
    assert.ok(h === null || (h >= 170 && h <= 330), `${look} has hue ${h}`);
  }
});

test("agents shown together differ until the looks run out", () => {
  const present = LOOKS.map((_, i) => `a${i}`);
  const lookOf = agentLooks()(present);
  assert.equal(new Set(present.map(lookOf)).size, LOOKS.length);
});

test("an agent keeps its look as the list reorders and others come and go", () => {
  const looks = agentLooks();
  const before = looks(["a", "b", "c"]);
  const kept = ["a", "b", "c"].map(before);
  const after = looks(["c", "new", "a", "b"]);
  assert.deepEqual(["a", "b", "c"].map(after), kept);
  assert.ok(!kept.includes(after("new")));
  const later = looks(["new", "b"]);
  assert.equal(later("b"), kept[1]);
});

test("a newcomer takes a look freed by an agent that left", () => {
  const looks = agentLooks();
  const first = looks(["a", "b"]);
  const freed = first("a");
  assert.equal(looks(["b", "c"])("c"), freed);
});

test("past the palette, a newcomer shares the least used look", () => {
  const present = [...LOOKS.map((_, i) => `a${i}`), "extra"];
  const lookOf = agentLooks()(present);
  assert.equal(lookOf("extra"), LOOKS[0]);
  assert.equal(lookOf("missing"), undefined);
});
