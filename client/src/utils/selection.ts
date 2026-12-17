// Checkbox selection in a list, like Gmail's: a click ticks or unticks one row and becomes the
// anchor; a shift-click gives every row from the anchor to the clicked one the clicked row's
// new state (ticking or unticking the whole range), and becomes the anchor in turn.

/**
 * The selection after clicking `clicked`'s checkbox. `order` is the rows in the order they're
 * shown; an anchor that isn't among them (filtered out, or none yet) makes it a plain click.
 */
export function clickSelection(
  selected: ReadonlySet<string>,
  order: readonly string[],
  anchor: string | null,
  clicked: string,
  shift: boolean,
): Set<string> {
  const next = new Set(selected);
  const tick = !selected.has(clicked);
  const from = shift && anchor !== null ? order.indexOf(anchor) : -1;
  const to = order.indexOf(clicked);
  if (from === -1 || to === -1) {
    if (tick) next.add(clicked);
    else next.delete(clicked);
    return next;
  }
  for (let i = Math.min(from, to); i <= Math.max(from, to); i++) {
    if (tick) next.add(order[i]);
    else next.delete(order[i]);
  }
  return next;
}

/** Only the rows still shown: a row that's filtered out or hidden is never acted on */
export function keepShown(selected: ReadonlySet<string>, shown: ReadonlySet<string>) {
  let changed = false;
  const next = new Set<string>();
  for (const id of selected) {
    if (shown.has(id)) next.add(id);
    else changed = true;
  }
  return changed ? next : selected;
}

/** The select-all checkbox: all shown rows ticked, some, or none */
export function selectAllState(selected: ReadonlySet<string>, shown: readonly string[]) {
  const ticked = shown.filter((id) => selected.has(id)).length;
  if (ticked === 0) return 'none';
  return ticked === shown.length ? 'all' : 'some';
}

/**
 * The row and select-all checkboxes: native, in the brand color, and drawn dark in the dark
 * theme (the app's `.dark` class doesn't set `color-scheme`, so they'd stay white)
 */
export const CHECKBOX_CLASS =
  'w-4 h-4 shrink-0 cursor-pointer accent-brand-600 disabled:cursor-default [.dark_&]:[color-scheme:dark]';

export const countTransactions = (n: number) => `${n} ${n === 1 ? 'transaction' : 'transactions'}`;

const SKIP_REASONS: Record<string, [string, string]> = {
  split: [
    'a split transaction (categorize its parts instead)',
    'split transactions (categorize their parts instead)',
  ],
  transfer: ['a transfer (transfers have no category)', 'transfers (transfers have no category)'],
  reconciled: ['reconciled', 'reconciled'],
  not_found: ['no longer there', 'no longer there'],
  exists: ['already there', 'already there'],
  currency_changed: [
    "its account's currency changed since",
    "their account's currency changed since",
  ],
};

/** The most transactions one group action takes (the server's limit for one request) */
export const MAX_BATCH_SIZE = 10_000;

/** What was skipped and why: "2 skipped: reconciled, a transfer (…)", or "" for none */
export function skippedSummary(skipped: { reason: string }[]) {
  if (!skipped.length) return '';
  const byReason = new Map<string, number>();
  for (const s of skipped) byReason.set(s.reason, (byReason.get(s.reason) ?? 0) + 1);
  const why = [...byReason]
    .map(([reason, n]) => {
      const [one, many] = SKIP_REASONS[reason] ?? [reason, reason];
      return n === 1 ? one : `${n} ${many}`;
    })
    .join(', ');
  return `${skipped.length} skipped: ${why}.`;
}

/**
 * What a group action did, in a sentence: "2 transactions moved to Groceries. 1 skipped: a
 * transfer (transfers have no category)."
 */
export function batchSummary(done: string, skipped: { reason: string }[]) {
  if (!skipped.length) return done;
  return `${done}. ${skippedSummary(skipped)}`;
}
