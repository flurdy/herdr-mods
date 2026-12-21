import assert from "node:assert/strict";
import test from "node:test";
import { inboxSections } from "../mods/t3-inbox/row-model.js";

function row(address, facts = {}) {
  return { a: { address, space: "here" }, address, since: 0, begun: 0, blocked: false, ...facts };
}

function sections(rows, options = {}) {
  return inboxSections(rows, { scope: [], pins: [], workOpen: true, ...options });
}

const ids = agents => agents.map(a => a.address);

test("pinned, needs input, working by start, then finished/idle by recency", () => {
  const model = sections([
    row("idle", { since: 900 }), row("pin", { working: true }),
    row("old run", { working: true, begun: 1 }), row("new run", { working: true, begun: 2 }),
    row("input", { blocked: true, since: 10 }), row("done", { since: 950 }),
    row("settled", { settledAt: [800] }), row("later", { hidden: true, napUntil: 1100 }),
  ], { pins: ["pin"] });
  const expected = ["pin", "input", "new run", "old run", "done", "idle"];
  assert.deepEqual(ids(model.cards), expected);
  assert.deepEqual(ids(model.ordered), [...expected, "later", "settled"]);
});

test("folding keeps the focused run visible and preserves keyboard access to other runs", () => {
  const model = sections([
    row("idle"), row("hidden run", { working: true, begun: 50 }),
    row("focused", { working: true, viewing: true }), row("input", { blocked: true }),
  ], { workOpen: false });
  assert.deepEqual(ids(model.cards), ["input", "focused", "idle"]);
  assert.deepEqual(ids(model.ordered), ["input", "hidden run", "focused", "idle"]);
});

test("a run awaiting input leaves Working without duplication, including under a space filter", () => {
  const run = row("run", { working: true });
  const list = [row("idle"), row("other", { a: { address: "other", space: "there" } }), run];
  const options = { scope: ["here"] };
  assert.deepEqual(ids(sections(list, options).cards), ["run", "idle"]);
  run.blocked = true;
  const model = sections(list, options);
  assert.deepEqual(ids(model.input), ["run"]);
  assert.deepEqual(ids(model.work), []);
  assert.deepEqual(ids(model.ordered), ["run", "idle"]);
});
