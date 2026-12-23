// An agent's own color for its logo on a full-size card, so several agents on one harness tell apart. Strong mid tones that
// read on light and dark themes alike, without the red, amber and green that say Failed, Needs you and Done.
export const LOOKS = ["#2499b8", "#5b8def", "#8b7cf6", "#c45fd1", "#d65fae", "#8a94a6"];

// Each agent keeps its look by address while it stays in the Inbox, whatever its status, title or place. A newcomer takes
// the least used look among the agents present (the first such in palette order), so none share until the palette runs out.
export function agentLooks() {
  const held = new Map();
  return (present) => {
    const here = new Set(present);
    for (const address of held.keys()) if (!here.has(address)) held.delete(address);
    for (const address of here) {
      if (held.has(address)) continue;
      const uses = LOOKS.map(() => 0);
      for (const i of held.values()) uses[i]++;
      held.set(address, uses.indexOf(Math.min(...uses)));
    }
    return (address) => LOOKS[held.get(address)];
  };
}
