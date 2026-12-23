import { URL } from "url";

// Foot's home-row hint alphabet.
export const ALPHABET = "sadfjklewcmpgh";
const MAX_ROWS = 8;
export const ROW_HEIGHT = 28;
const CHROME_HEIGHT = 100;

const CLOSERS = { ")": "(", "]": "[", "}": "{" };
const trimEnd = text => text.replace(/[.,;:!?…]+$/u, "");

// Drops prose and Markdown delimiters, but keeps balanced brackets in the address.
function trimLink(raw) {
  let link = trimEnd(raw);
  for (;;) {
    const last = link.slice(-1), opener = CLOSERS[last];
    if (!opener || link.split(last).length <= link.split(opener).length) return link;
    link = trimEnd(link.slice(0, -1));
  }
}

export function extractLinks(text) {
  const links = new Map();
  for (const raw of text.match(/(?:https?:\/\/|\bwww\.)[^\s<>"'`\x00-\x1f\x7f]+/gi) ?? []) {
    const link = trimLink(raw), url = /^www\./i.test(link) ? `https://${link}` : link;
    try {
      const { href } = new URL(url);
      if (!links.has(href)) links.set(href, url);
    } catch (_) { /* An incomplete address is not a link. */ }
  }
  return [...links.values()];
}

// Every hint has the same length, so none opens before a longer one is typed.
export function labelLinks(urls) {
  let width = 1;
  while (ALPHABET.length ** width < urls.length) width++;
  return urls.map((url, index) => {
    let hint = "";
    for (let i = 0, value = index; i < width; i++, value = Math.floor(value / ALPHABET.length)) {
      hint = ALPHABET[value % ALPHABET.length] + hint;
    }
    return { hint, url };
  });
}

export function pageRows(rows, at, height) {
  const count = Math.max(1, Math.min(MAX_ROWS, Math.floor((height - CHROME_HEIGHT) / ROW_HEIGHT)));
  const start = Math.max(0, Math.min(at - Math.floor(count / 2), rows.length - count));
  return { start, visible: rows.slice(start, start + count) };
}
