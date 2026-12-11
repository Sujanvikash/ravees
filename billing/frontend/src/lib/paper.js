import { useSyncExternalStore } from 'react';

/** Which paper the bill on the page prints on: 'thermal' (the 80mm receipt roll) or 'a4'. Picked per bill in
 *  Collect payment (80mm unless A4 is chosen there) and changeable for a reprint on the sale-complete dialog. Held in
 *  memory only, never saved, so a counter can't stay stuck on A4: every bill starts on the 80mm roll. */
const OLD_KEY = 'billing-bill-paper'; // where the choice used to be kept for good; cleared so it's never read again
let paper = 'thermal';
const listeners = new Set();

try {
  window.localStorage.removeItem(OLD_KEY);
} catch {
  // nothing to clear (private browsing, storage blocked)
}

export const getPaper = () => paper;

export const setPaper = (next) => {
  paper = next === 'a4' ? 'a4' : 'thermal';
  listeners.forEach((l) => l());
};

const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const usePaper = () => useSyncExternalStore(subscribe, getPaper);
