import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HEADER, splitState, toggleSplit } from '../mods/project-spaces/split.js';

const layout = JSON.parse(readFileSync(new URL('../layouts/inbox-trial.json', import.meta.url)));
const column = () => structuredClone(layout.children[0].children[1]);

function fixture() {
  const node = column(), [spaces, agents] = node.children;
  const storage = new Map();
  const toggle = () => toggleSplit(node, storage.get('saved'),
    split => storage.set('saved', structuredClone(split)),
    (id,size) => { node.children.find(n => n.id === id).size = size; });
  return {node, spaces, agents, toggle, storage};
}

test('fold fits the shipped header, preserves the Agents weight and restores a resized split', () => {
  const {node,spaces,agents,toggle} = fixture();
  assert.equal(spaces.min, HEADER);
  assert.equal(agents.min,90);
  spaces.size = {weight:0.37};
  agents.size = {weight:0.63};
  toggle();
  assert.equal(splitState(node).folded,true);
  assert.deepEqual(spaces.size,{px:42});
  assert.deepEqual(agents.size,{weight:0.63});
  toggle();
  assert.deepEqual(spaces.size,{weight:0.37});
  assert.deepEqual(agents.size,{weight:0.63});
  spaces.size = {px:245};
  toggle(); toggle();
  assert.deepEqual(spaces.size,{px:245});
});

test('the previous 32px fold still restores its saved split, then uses the taller header', () => {
  const {node,spaces,agents,toggle,storage} = fixture();
  spaces.size = {px:32};
  storage.set('saved',{spaces:{weight:3},agents:{weight:2}});
  assert.equal(splitState(node).folded,true);
  toggle();
  assert.deepEqual(spaces.size,{weight:3});
  assert.deepEqual(agents.size,{weight:2});
  toggle();
  assert.deepEqual(spaces.size,{px:42});
  assert.equal(spaces.min,32);
  toggle();
  assert.deepEqual(spaces.size,{weight:3});
});

test('Agents gets the spare height even when previously fixed; dragging open replaces stale memory', () => {
  const {node,spaces,agents,toggle} = fixture();
  agents.size = {px:340};
  toggle();
  assert.deepEqual(agents.size,{weight:1});
  toggle();
  assert.deepEqual(agents.size,{px:340});
  toggle();
  spaces.size = {weight:7}; agents.size = {weight:3};
  assert.equal(splitState(node).folded,false);
  toggle(); toggle();
  assert.deepEqual(spaces.size,{weight:7});
  assert.deepEqual(agents.size,{weight:3});
});

test('legacy and unrelated layouts cannot fold; lost or invalid memory cannot trap the header', () => {
  const {node,spaces,toggle,storage} = fixture();
  assert.equal(splitState(null),null);
  spaces.min = 90;
  assert.equal(splitState(node),null);
  toggle(); assert.equal(storage.size,0);
  spaces.min = HEADER;
  spaces.size = {px:HEADER};
  storage.set('saved',{spaces:{px:HEADER},agents:{weight:-2}});
  toggle();
  assert.deepEqual(spaces.size,{weight:1});
  node.children.pop();
  assert.equal(splitState(node),null);
});
