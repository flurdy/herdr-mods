// An agent's own color for its logo on a full-size card, so several agents on one harness tell apart. Strong mid tones that
// read on light and dark themes alike, without the red, amber and green that say Failed, Needs you and Done.
export const LOOKS = ["#2499b8", "#5b8def", "#8b7cf6", "#c45fd1", "#d65fae", "#8a94a6"];

export function agentLooks() {
  let held = new Map();
  return (present, cards = present) => {
    const visible = new Set(cards), next = new Map();
    const uses = LOOKS.map(() => 0);
    // Reserve one owner per colour in the previous frame's order, not the current sort order.
    for (const [address, i] of held) {
      if (!visible.has(address) || uses[i]) continue;
      next.set(address, i);
      uses[i]++;
    }
    for (const address of visible) {
      if (next.has(address)) continue;
      const least = Math.min(...uses);
      const i = least === 0 ? uses.indexOf(0) : held.get(address) ?? uses.indexOf(least);
      next.set(address, i);
      uses[i]++;
    }
    // Remember hidden agents last so they never displace a card that stayed visible.
    for (const address of present) {
      if (!visible.has(address) && held.has(address)) next.set(address, held.get(address));
    }
    held = next;
    return (address) => LOOKS[next.get(address)];
  };
}
