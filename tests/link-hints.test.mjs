import assert from "node:assert/strict";
import test from "node:test";

import { ALPHABET, extractLinks, labelLinks, pageRows } from "../mods/link-hints/links.js";

test("keeps web links only, in screen order and once each", () => {
  const screen = [
    "see https://example.com/b then http://example.org/a",
    "again https://example.com/b, www.example.net/docs",
    "file:///etc/passwd javascript:alert(1) ftp://example.com https:// !echo hi",
  ].join("\n");
  assert.deepEqual(extractLinks(screen), [
    "https://example.com/b", "http://example.org/a", "https://www.example.net/docs",
  ]);
});

test("drops surrounding punctuation but keeps balanced brackets", () => {
  assert.deepEqual(extractLinks("(see http://example.net/wiki_(x))."), ["http://example.net/wiki_(x)"]);
  assert.deepEqual(extractLinks("[docs](https://example.com/a?b=1#c)!"), ["https://example.com/a?b=1#c"]);
  assert.deepEqual(extractLinks('"https://example.com/q", <https://example.com/r>…'), [
    "https://example.com/q", "https://example.com/r",
  ]);
});

test("no hint is the start of another", () => {
  for (const count of [1, ALPHABET.length, ALPHABET.length + 1, 300]) {
    const hints = labelLinks(Array.from({ length: count }, (_, i) => `https://example.com/${i}`)).map(l => l.hint);
    assert.equal(new Set(hints).size, count);
    assert.equal(new Set(hints.map(h => h.length)).size, 1);
  }
});

test("the selected row stays visible in long lists and short windows", () => {
  const rows = Array.from({ length: 40 }, (_, i) => i);
  for (const height of [60, 200, 800]) for (const at of [0, 20, 39]) {
    const { start, visible } = pageRows(rows, at, height);
    assert.ok(visible.includes(at));
    assert.equal(visible[0], start);
  }
  assert.deepEqual(pageRows([], 0, 800).visible, []);
});
