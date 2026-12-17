import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.js';
import {
  accounts,
  categories,
  categoryGroups,
  scheduleOccurrences,
  schedules,
  transactions,
} from '../db/schema.js';
import { accountsRouter } from './accounts.js';
import { transactionsRouter } from './transactions.js';

// POST /transactions/batch: the transaction list's group actions. Its own file, so the
// database holds only this test's data.

let server: Server;
let base: string;

beforeAll(async () => {
  migrate(db, { migrationsFolder: 'src/db/migrations' });
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use('/api/accounts', accountsRouter);
  app.use('/api/transactions', transactionsRouter);
  server = await new Promise<Server>((r) => {
    const s = app.listen(0, '127.0.0.1', () => r(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  db.insert(categoryGroups).values({ id: 'g-b', name: 'Batch', isIncome: 0 }).run();
  db.insert(categories)
    .values([
      { id: 'c-food', groupId: 'g-b', name: 'Food' },
      { id: 'c-fun', groupId: 'g-b', name: 'Fun' },
    ])
    .run();
});
afterAll(() => server.close());

const call = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};
const batch = (body: unknown) => call('POST', '/transactions/batch', body);

async function account(name: string) {
  const { body } = await call('POST', '/accounts', { name, type: 'checking', startingBalance: 0 });
  return body.id as string;
}
async function plain(accountId: string, amount = -1_000, categoryId: string | null = null) {
  const { body } = await call('POST', '/transactions', {
    accountId,
    date: '2097-03-01',
    amount,
    payeeName: 'Shop',
    categoryId,
  });
  return body.id as string;
}
async function split(accountId: string) {
  const { body } = await call('POST', '/transactions', {
    accountId,
    date: '2097-03-02',
    amount: -3_000,
    payeeName: 'Market',
    splits: [
      { categoryId: 'c-food', amount: -2_000 },
      { categoryId: 'c-fun', amount: -1_000 },
    ],
  });
  return body.id as string;
}
async function transfer(from: string, to: string) {
  const { status, body } = await call('POST', '/transactions/transfer', {
    fromAccountId: from,
    toAccountId: to,
    date: '2097-03-03',
    amount: 5_000,
  });
  if (status >= 300) throw new Error(`transfer: ${status} ${JSON.stringify(body)}`);
  // Answers with both sides, the outflow first
  return row((body as { id: string }[])[0].id)!;
}
const row = (id: string) => db.select().from(transactions).where(eq(transactions.id, id)).get();
/** Every transaction of these accounts, in a stable order, for before/after comparisons */
const dump = (accountIds: string[]) =>
  db
    .select()
    .from(transactions)
    .where(inArray(transactions.accountId, accountIds))
    .all()
    .sort((a, b) => a.id.localeCompare(b.id));

describe('setCategory', () => {
  it('sets the category and skips splits, transfers, reconciled and missing rows', async () => {
    const a = await account('Cat A');
    const b = await account('Cat B');
    const p1 = await plain(a);
    const p2 = await plain(a, -500, 'c-fun');
    const s = await split(a);
    const t = await transfer(a, b);
    const r = await plain(a);
    db.update(transactions).set({ reconciled: 1 }).where(eq(transactions.id, r)).run();

    const { status, body } = await batch({
      action: 'setCategory',
      items: [p1, p2, s, t.id, r, 'missing-id'].map((id) => ({ id, categoryId: 'c-food' })),
    });
    expect(status).toBe(200);
    expect(body.updated.sort()).toEqual([p1, p2].sort());
    expect(body.skipped).toEqual(
      expect.arrayContaining([
        { id: s, reason: 'split' },
        { id: t.id, reason: 'transfer' },
        { id: r, reason: 'reconciled' },
        { id: 'missing-id', reason: 'not_found' },
      ]),
    );
    expect(row(p1)!.categoryId).toBe('c-food');
    expect(row(p2)!.categoryId).toBe('c-food');
    expect(body.before).toEqual(
      expect.arrayContaining([
        { id: p1, categoryId: null },
        { id: p2, categoryId: 'c-fun' },
      ]),
    );

    // Undo sends the previous categories back
    await batch({ action: 'setCategory', items: body.before });
    expect(row(p1)!.categoryId).toBeNull();
    expect(row(p2)!.categoryId).toBe('c-fun');
  });

  it('refuses an unknown category without changing anything', async () => {
    const a = await account('Cat C');
    const p = await plain(a, -100, 'c-fun');
    const { status } = await batch({
      action: 'setCategory',
      items: [{ id: p, categoryId: 'no-such-category' }],
    });
    expect(status).toBe(404);
    expect(row(p)!.categoryId).toBe('c-fun');
  });

  it('rejects malformed and empty batches', async () => {
    expect((await batch({ action: 'setCategory', items: [] })).status).toBe(400);
    expect((await batch({ action: 'delete', ids: [] })).status).toBe(400);
    expect((await batch({ action: 'explode', ids: ['x'] })).status).toBe(400);
  });
});

describe('delete and restore', () => {
  it('deletes splits with their parts and unlinks a transfer whose other side stays', async () => {
    const a = await account('Del A');
    const b = await account('Del B');
    const p = await plain(a);
    const s = await split(a);
    const t = await transfer(a, b);
    const other = t.transferTransactionId!;

    const { status, body } = await batch({ action: 'delete', ids: [p, s, t.id] });
    expect(status).toBe(200);
    expect(body.deleted.sort()).toEqual([p, s, t.id].sort());
    expect(body.skipped).toEqual([]);
    expect(row(p)).toBeUndefined();
    expect(
      db.select().from(transactions).where(eq(transactions.parentTransactionId, s)).all(),
    ).toHaveLength(0);
    expect(row(other)!.transferTransactionId).toBeNull();
  });

  it('skips reconciled transactions', async () => {
    const a = await account('Del C');
    const r = await plain(a);
    db.update(transactions).set({ reconciled: 1 }).where(eq(transactions.id, r)).run();
    const { body } = await batch({ action: 'delete', ids: [r] });
    expect(body.deleted).toEqual([]);
    expect(body.skipped).toEqual([{ id: r, reason: 'reconciled' }]);
    expect(row(r)).toBeDefined();
  });

  it('restores with the same ids, parts, transfer links and paid schedule occurrences', async () => {
    const a = await account('Undo A');
    const b = await account('Undo B');
    const p = await plain(a, -700, 'c-food');
    const s = await split(a);
    const t = await transfer(a, b);
    db.insert(schedules)
      .values({
        id: 'sch-undo',
        name: 'Rent',
        amount: -700,
        recurrenceType: 'monthly',
        startDate: '2097-03-01',
        accountId: a,
      } as typeof schedules.$inferInsert)
      .run();
    db.insert(scheduleOccurrences)
      .values({
        id: 'occ-undo',
        scheduleId: 'sch-undo',
        scheduledDate: '2097-03-01',
        expectedDate: '2097-03-01',
        expectedAmount: -700,
        status: 'paid',
        matchedTransactionId: p,
        matchType: 'manual',
        paidAt: '2097-03-01',
      })
      .run();
    const before = dump([a, b]);

    const { body } = await batch({ action: 'delete', ids: [p, s, t.id] });
    expect(
      db.select().from(scheduleOccurrences).where(eq(scheduleOccurrences.id, 'occ-undo')).get()!
        .matchedTransactionId,
    ).toBeNull();

    const restored = await batch({ action: 'restore', snapshot: body.snapshot });
    expect(restored.status).toBe(200);
    expect(restored.body.restored.sort()).toEqual([p, s, t.id].sort());
    expect(dump([a, b])).toEqual(before);
    const occ = db
      .select()
      .from(scheduleOccurrences)
      .where(eq(scheduleOccurrences.id, 'occ-undo'))
      .get()!;
    expect(occ).toMatchObject({ status: 'paid', matchedTransactionId: p, paidAt: '2097-03-01' });

    // Restoring twice changes nothing: the ids are taken
    const again = await batch({ action: 'restore', snapshot: body.snapshot });
    expect(again.body.restored).toEqual([]);
    expect(dump([a, b])).toEqual(before);
  });

  it('deleting both sides of a transfer and undoing gives back the linked pair', async () => {
    const a = await account('Pair A');
    const b = await account('Pair B');
    const t = await transfer(a, b);
    const before = dump([a, b]);
    const { body } = await batch({ action: 'delete', ids: [t.id, t.transferTransactionId!] });
    expect(body.deleted).toHaveLength(2);
    expect(dump([a, b])).toEqual([]);
    await batch({ action: 'restore', snapshot: body.snapshot });
    expect(dump([a, b])).toEqual(before);
  });

  it('any mix of transactions comes back exactly after delete then restore', async () => {
    const a = await account('Prop A');
    const b = await account('Prop B');
    const kinds = ['plain', 'categorized', 'split', 'transfer'] as const;
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({ kind: fc.constantFrom(...kinds), pick: fc.boolean() }), {
          minLength: 1,
          maxLength: 6,
        }),
        async (specs) => {
          const made: string[] = [];
          for (const { kind } of specs) {
            if (kind === 'plain') made.push(await plain(a));
            else if (kind === 'categorized') made.push(await plain(a, -250, 'c-fun'));
            else if (kind === 'split') made.push(await split(a));
            else {
              const t = await transfer(a, b);
              made.push(t.id, t.transferTransactionId!);
            }
          }
          const picked = made.filter((_, i) => specs[Math.min(i, specs.length - 1)].pick);
          const chosen = picked.length ? picked : [made[0]];
          const before = dump([a, b]);
          const { body } = await batch({ action: 'delete', ids: chosen });
          expect(body.deleted.sort()).toEqual([...new Set(chosen)].sort());
          await batch({ action: 'restore', snapshot: body.snapshot });
          expect(dump([a, b])).toEqual(before);
        },
      ),
      { numRuns: 25 },
    );
  });
});

describe('review fixes', () => {
  it('leaves a split whole when one of its parts is reconciled', async () => {
    const a = await account('Fix split');
    const s = await split(a);
    const parts = db
      .select()
      .from(transactions)
      .where(eq(transactions.parentTransactionId, s))
      .all();
    db.update(transactions).set({ reconciled: 1 }).where(eq(transactions.id, parts[0].id)).run();
    const before = dump([a]);
    const { status, body } = await batch({ action: 'delete', ids: [s, parts[1].id] });
    expect(status).toBe(200);
    expect(body.deleted).toEqual([]);
    expect(
      body.skipped.sort((x: { id: string }, y: { id: string }) => x.id.localeCompare(y.id)),
    ).toEqual(
      [
        { id: s, reason: 'reconciled' },
        { id: parts[1].id, reason: 'reconciled' },
      ].sort((x, y) => x.id.localeCompare(y.id)),
    );
    expect(dump([a])).toEqual(before);
  });

  it("doesn't restore into an account whose currency changed", async () => {
    const a = await account('Fix currency');
    const p = await plain(a);
    const { body } = await batch({ action: 'delete', ids: [p] });
    expect(body.snapshot.accounts).toEqual([{ id: a, currency: null }]);
    db.update(accounts).set({ currency: 'JPY' }).where(eq(accounts.id, a)).run();
    const restored = await batch({ action: 'restore', snapshot: body.snapshot });
    expect(restored.status).toBe(200);
    expect(restored.body.restored).toEqual([]);
    expect(restored.body.skipped).toEqual([{ id: p, reason: 'currency_changed' }]);
    expect(row(p)).toBeUndefined();
  });

  it('relinks a transfer partner only if it still matches, and clears its category', async () => {
    const a = await account('Fix relink A');
    const b = await account('Fix relink B');
    const t1 = await transfer(a, b);
    const t2 = await transfer(a, b);
    const del = await batch({ action: 'delete', ids: [t1.id, t2.id] });
    const [p1, p2] = [t1.transferTransactionId!, t2.transferTransactionId!];
    // While unlinked: one partner gets a category, the other a different amount
    db.update(transactions).set({ categoryId: 'c-food' }).where(eq(transactions.id, p1)).run();
    db.update(transactions).set({ amount: 1 }).where(eq(transactions.id, p2)).run();

    await batch({ action: 'restore', snapshot: del.body.snapshot });
    expect(row(t1.id)!.transferTransactionId).toBe(p1);
    expect(row(p1)).toMatchObject({ transferTransactionId: t1.id, categoryId: null });
    // Not equal and opposite any more: both come back unlinked
    expect(row(t2.id)!.transferTransactionId).toBeNull();
    expect(row(p2)!.transferTransactionId).toBeNull();
  });

  it('accepts converted amounts larger than any entered amount in a snapshot', async () => {
    const a = await account('Fix main amount');
    const p = await plain(a);
    const { body } = await batch({ action: 'delete', ids: [p] });
    body.snapshot.rows[0].mainAmount = -12_000_000_000_000;
    body.snapshot.rows[0].mainAmountSource = 'manual';
    const restored = await batch({ action: 'restore', snapshot: body.snapshot });
    expect(restored.status).toBe(200);
    expect(restored.body.restored).toEqual([p]);
  });

  it("refuses a deletion whose undo snapshot couldn't be sent back, deleting nothing", async () => {
    const a = await account('Fix oversized');
    const notes = 'x'.repeat(5_000);
    const many = Array.from({ length: 2_000 }, (_, i) => ({
      id: `big-${i}`,
      accountId: a,
      date: '2097-04-01',
      amount: -100,
      notes,
    }));
    for (let i = 0; i < many.length; i += 200) {
      db.insert(transactions)
        .values(many.slice(i, i + 200))
        .run();
    }
    const { status } = await batch({ action: 'delete', ids: many.map((r) => r.id) });
    expect(status).toBe(413);
    expect(dump([a])).toHaveLength(many.length);
  });
});
