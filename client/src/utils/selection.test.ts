import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  batchSummary,
  clickSelection,
  keepShown,
  selectAllState,
  skippedSummary,
} from './selection';

const ORDER = ['a', 'b', 'c', 'd', 'e', 'f'];
const arbOrder = fc.uniqueArray(fc.string({ minLength: 1, maxLength: 4 }), {
  minLength: 1,
  maxLength: 20,
});
/** A list, a selection of some of its rows, an anchor and a clicked row */
const arbClick = arbOrder.chain((order) =>
  fc.record({
    order: fc.constant(order),
    selected: fc.subarray(order).map((s) => new Set(s)),
    anchor: fc.option(fc.constantFrom(...order), { nil: null }),
    clicked: fc.constantFrom(...order),
    shift: fc.boolean(),
  }),
);

describe('clickSelection (Gmail-style)', () => {
  it('a plain click toggles only the clicked row', () => {
    fc.assert(
      fc.property(arbClick, ({ order, selected, anchor, clicked }) => {
        const next = clickSelection(selected, order, anchor, clicked, false);
        expect(next.has(clicked)).toBe(!selected.has(clicked));
        for (const id of order) if (id !== clicked) expect(next.has(id)).toBe(selected.has(id));
      }),
    );
  });

  it('a shift-click gives the whole range the clicked row new state, and nothing else', () => {
    fc.assert(
      fc.property(arbClick, ({ order, selected, anchor, clicked }) => {
        const next = clickSelection(selected, order, anchor, clicked, true);
        const tick = !selected.has(clicked);
        const from = anchor === null ? order.indexOf(clicked) : order.indexOf(anchor);
        const [lo, hi] = [
          Math.min(from, order.indexOf(clicked)),
          Math.max(from, order.indexOf(clicked)),
        ];
        order.forEach((id, i) => {
          expect(next.has(id)).toBe(i >= lo && i <= hi ? tick : selected.has(id));
        });
      }),
    );
  });

  it('ticks and unticks ranges like Gmail', () => {
    let s = clickSelection(new Set(), ORDER, null, 'b', false);
    s = clickSelection(s, ORDER, 'b', 'e', true);
    expect([...s].sort()).toEqual(['b', 'c', 'd', 'e']);
    // Shift-clicking a ticked row unticks back to the anchor (now e)
    s = clickSelection(s, ORDER, 'e', 'c', true);
    expect([...s].sort()).toEqual(['b']);
    // Ranges go upward too
    s = clickSelection(s, ORDER, 'c', 'a', true);
    expect([...s].sort()).toEqual(['a', 'b', 'c']);
  });

  it('an anchor that is no longer shown makes it a plain click', () => {
    const s = clickSelection(new Set(['x']), ORDER, 'x', 'd', true);
    expect([...s].sort()).toEqual(['d', 'x']);
  });
});

describe('keepShown and selectAllState', () => {
  it('keeps only shown rows, and the same set when nothing was hidden', () => {
    fc.assert(
      fc.property(arbOrder, arbOrder, (selected, shown) => {
        const sel = new Set(selected);
        const next = keepShown(sel, new Set(shown));
        expect([...next].sort()).toEqual(selected.filter((id) => shown.includes(id)).sort());
        if (selected.every((id) => shown.includes(id))) expect(next).toBe(sel);
      }),
    );
  });

  it('says whether all, some or none of the shown rows are ticked', () => {
    expect(selectAllState(new Set(), ORDER)).toBe('none');
    expect(selectAllState(new Set(['a']), ORDER)).toBe('some');
    expect(selectAllState(new Set(ORDER), ORDER)).toBe('all');
  });
});

describe('batchSummary', () => {
  it('names each reason once, with counts', () => {
    expect(batchSummary('Deleted 3 transactions', [])).toBe('Deleted 3 transactions');
    expect(
      batchSummary('2 transactions moved to Food', [
        { reason: 'transfer' },
        { reason: 'split' },
        { reason: 'split' },
      ]),
    ).toBe(
      '2 transactions moved to Food. 3 skipped: a transfer (transfers have no category), 2 split transactions (categorize their parts instead).',
    );
  });
});

describe('skippedSummary', () => {
  it('is empty when nothing was skipped, and names the reasons otherwise', () => {
    expect(skippedSummary([])).toBe('');
    expect(skippedSummary([{ reason: 'currency_changed' }, { reason: 'exists' }])).toBe(
      "2 skipped: its account's currency changed since, already there.",
    );
  });
});
