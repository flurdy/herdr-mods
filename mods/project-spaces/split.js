// The layout, including any divider drags since the last click, owns the folded state.
export const HEADER = 32;
export const FOLDED_HEIGHT = 42;
// Older saved folds used the layout minimum, which is still the expanded header height.
const foldedSize = size => size.px === HEADER || size.px === FOLDED_HEIGHT;

function size(value) {
  if (Number.isFinite(value?.weight) && value.weight > 0) return { weight: value.weight };
  if (Number.isFinite(value?.px) && value.px >= HEADER) return { px: value.px };
  return null;
}

export function splitState(column) {
  if (column?.type !== 'column' || column.children?.length !== 2) return null;
  const [top, bottom] = column.children;
  if (top.id !== 'spaces' || bottom.id !== 'agents' || top.min !== HEADER || bottom.hidden) return null;
  const spaces = size(top.size), agents = size(bottom.size);
  if (!spaces || !agents) return null;
  return { spaces, agents, folded: foldedSize(spaces) };
}

export function toggleSplit(column, saved, remember, resize) {
  const state = splitState(column);
  if (!state) return;
  const { spaces, agents, folded } = state;
  if (!folded) {
    remember({ spaces, agents });
    if (agents.px) resize('agents', { weight: 1 });
    resize('spaces', { px: FOLDED_HEIGHT });
    return;
  }
  const previous = size(saved?.spaces), other = size(saved?.agents);
  if (!previous || foldedSize(previous) || !other) {
    resize('spaces', { weight: agents.weight ?? 1 });
    return;
  }
  resize('spaces', previous);
  if (other.px !== agents.px || other.weight !== agents.weight) resize('agents', other);
}
