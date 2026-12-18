import { inArray } from 'drizzle-orm';
import { db } from '../db/index.js';
import {
  accounts,
  categories,
  payees,
  schedules,
  scheduleOccurrences,
  transactions,
} from '../db/schema.js';
import { deleteTransactionRowIn } from './transactionHelpers.js';
import { accountCurrency, currencyContext, refreshMainAmounts } from './mainAmountService.js';
import { pairProblem } from './transferService.js';

// Changes to many transactions at once (the transaction list's group actions). Each batch runs
// in one database transaction and answers per row: what was done and what was skipped, and why.

export type TxRow = typeof transactions.$inferSelect;
export type OccurrenceRow = typeof scheduleOccurrences.$inferSelect;

/** Why a row was left alone */
export type SkipReason =
  'not_found' | 'reconciled' | 'split' | 'transfer' | 'exists' | 'currency_changed';
export interface Skipped {
  id: string;
  reason: SkipReason;
}

/** Everything a batch delete took away, enough to put it back exactly (undo) */
export interface DeletedSnapshot {
  /** The deleted transactions and their split parts, as they were */
  rows: TxRow[];
  /** Other sides of deleted transfers (not deleted themselves), as they were */
  partners: TxRow[];
  /** Schedule occurrences a deleted row had paid, as they were */
  occurrences: OccurrenceRow[];
  /** The currency each deleted row's account was in: amounts only mean the same in it */
  accounts: { id: string; currency: string | null }[];
}

/**
 * Undo sends the snapshot back in one request, which the server only accepts up to its JSON
 * body limit (10 MB); a deletion whose snapshot wouldn't fit is refused before anything is
 * deleted. Kept below the limit for the request's own wrapping.
 */
export const MAX_SNAPSHOT_BYTES = 9 * 1024 * 1024;
/** The restore request's own limits on each list (routes/transactions.ts) */
export const MAX_SNAPSHOT_ROWS = 500_000;
export const MAX_SNAPSHOT_PARTNERS = 10_000;

export class BatchError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const byId = <T extends { id: string }>(rows: T[]) => new Map(rows.map((r) => [r.id, r]));

function rowsIn(ids: string[]): TxRow[] {
  return ids.length
    ? db.select().from(transactions).where(inArray(transactions.id, ids)).all()
    : [];
}

/**
 * Sets each transaction's category. Split transactions (categorized through their parts),
 * transfers (which have none) and reconciled transactions are skipped. `before` holds each
 * updated row's previous category, which is what undo sends back.
 */
export function setCategories(items: { id: string; categoryId: string | null }[]) {
  const wanted = [...new Set(items.map((i) => i.categoryId).filter((c): c is string => !!c))];
  if (wanted.length) {
    const found = db
      .select({ id: categories.id })
      .from(categories)
      .where(inArray(categories.id, wanted))
      .all();
    if (found.length !== wanted.length) throw new BatchError(404, 'Category not found');
  }

  const existing = byId(rowsIn([...new Set(items.map((i) => i.id))]));
  const updated: string[] = [];
  const skipped: Skipped[] = [];
  const before: { id: string; categoryId: string | null }[] = [];
  const seen = new Set<string>();

  db.transaction((tx) => {
    for (const { id, categoryId } of items) {
      if (seen.has(id)) continue;
      seen.add(id);
      const row = existing.get(id);
      if (!row) skipped.push({ id, reason: 'not_found' });
      else if (row.reconciled === 1) skipped.push({ id, reason: 'reconciled' });
      else if (row.isParent === 1 && categoryId) skipped.push({ id, reason: 'split' });
      else if (row.transferTransactionId && categoryId) skipped.push({ id, reason: 'transfer' });
      else {
        tx.update(transactions)
          .set({ categoryId })
          .where(inArray(transactions.id, [id]))
          .run();
        updated.push(id);
        before.push({ id, categoryId: row.categoryId });
      }
    }
    refreshMainAmounts(updated, { keepManual: true });
  });

  return { updated, skipped, before };
}

/**
 * Deletes transactions with their split parts, like deleting them one by one (transfers'
 * other sides become ordinary transactions, schedule occurrences they paid are pending again).
 * Reconciled ones are skipped. Returns a snapshot taken before anything changed, for undo.
 */
export function deleteMany(ids: string[]) {
  const unique = [...new Set(ids)];
  const targets = rowsIn(unique);
  const found = byId(targets);
  const skipped: Skipped[] = [];
  for (const id of unique) if (!found.has(id)) skipped.push({ id, reason: 'not_found' });

  const deletable = targets.filter((r) => {
    if (r.reconciled === 1) {
      skipped.push({ id: r.id, reason: 'reconciled' });
      return false;
    }
    return true;
  });
  // A part whose split transaction is deleted too goes with it
  const deletableIds = new Set(deletable.map((r) => r.id));
  const candidates = deletable.filter(
    (r) => !r.parentTransactionId || !deletableIds.has(r.parentTransactionId),
  );

  // Snapshot everything first: deleting one side of a transfer changes the other
  const candidateParts = candidates.length
    ? db
        .select()
        .from(transactions)
        .where(
          inArray(
            transactions.parentTransactionId,
            candidates.map((r) => r.id),
          ),
        )
        .all()
    : [];
  // A split with a reconciled part is left whole: deleting it would delete the locked part
  const locked = new Set(
    candidateParts.filter((p) => p.reconciled === 1).map((p) => p.parentTransactionId!),
  );
  const roots = candidates.filter((r) => !locked.has(r.id));
  const parts = candidateParts.filter((p) => !locked.has(p.parentTransactionId!));
  for (const r of deletable) {
    if (locked.has(r.id) || (r.parentTransactionId && locked.has(r.parentTransactionId))) {
      skipped.push({ id: r.id, reason: 'reconciled' });
    }
  }
  const kept = deletable.filter(
    (r) => !locked.has(r.id) && !(r.parentTransactionId && locked.has(r.parentTransactionId)),
  );
  const rows = [...byId([...roots, ...parts]).values()];
  const goneIds = new Set(rows.map((r) => r.id));
  const partners = rowsIn(
    roots
      .map((r) => r.transferTransactionId)
      .filter((id): id is string => !!id && !goneIds.has(id)),
  );
  const occurrences = goneIds.size
    ? db
        .select()
        .from(scheduleOccurrences)
        .where(inArray(scheduleOccurrences.matchedTransactionId, [...goneIds]))
        .all()
    : [];

  const ctx = currencyContext();
  const snapshot: DeletedSnapshot = {
    rows,
    partners,
    occurrences,
    accounts: [...new Set(rows.map((r) => r.accountId))].map((id) => ({
      id,
      currency: accountCurrency(id, ctx),
    })),
  };
  // Undo has to be able to send this back: refuse now rather than delete without a way back
  if (
    rows.length > MAX_SNAPSHOT_ROWS ||
    occurrences.length > MAX_SNAPSHOT_ROWS ||
    partners.length > MAX_SNAPSHOT_PARTNERS ||
    new TextEncoder().encode(JSON.stringify(snapshot)).length > MAX_SNAPSHOT_BYTES
  ) {
    throw new BatchError(413, 'Too many transactions to delete at once. Delete fewer at a time.');
  }

  const deleted: string[] = [];
  db.transaction((tx) => {
    for (const row of roots) {
      // Read again: an earlier deletion may have unlinked this transfer's other side
      const current = tx
        .select()
        .from(transactions)
        .where(inArray(transactions.id, [row.id]))
        .get();
      if (!current) continue;
      deleteTransactionRowIn(tx, current);
      deleted.push(row.id);
    }
  });
  for (const r of kept) if (!roots.includes(r)) deleted.push(r.id);

  return { deleted, skipped, snapshot };
}

/**
 * Puts back what `deleteMany` took away, with the same ids: split parts, transfer links and
 * paid schedule occurrences included. A row whose id is taken again is skipped; links to
 * anything that changed since (an account, category or payee deleted, a transfer's other side
 * linked elsewhere) are dropped rather than restored half-way.
 */
export function restoreDeleted(snapshot: DeletedSnapshot) {
  const ids = snapshot.rows.map((r) => r.id);
  const taken = new Set(rowsIn(ids).map((r) => r.id));
  const skipped: Skipped[] = [];
  const has = (table: typeof accounts | typeof categories | typeof payees | typeof schedules) => {
    return (wanted: (string | null)[]) => {
      const list = [...new Set(wanted.filter((v): v is string => !!v))];
      return new Set(
        list.length
          ? db
              .select({ id: table.id })
              .from(table)
              .where(inArray(table.id, list))
              .all()
              .map((r) => r.id)
          : [],
      );
    };
  };
  const liveAccounts = has(accounts)(snapshot.rows.map((r) => r.accountId));
  const liveCategories = has(categories)(snapshot.rows.map((r) => r.categoryId));
  const livePayees = has(payees)([
    ...snapshot.rows.map((r) => r.payeeId),
    ...snapshot.partners.map((r) => r.payeeId),
  ]);
  const liveSchedules = has(schedules)(snapshot.rows.map((r) => r.scheduleId));

  // An amount only means the same in the currency it was entered in
  const ctx = currencyContext();
  const snapshotCurrency = new Map(snapshot.accounts.map((a) => [a.id, a.currency]));
  const currencyChanged = (accountId: string) =>
    !snapshotCurrency.has(accountId) ||
    snapshotCurrency.get(accountId) !== accountCurrency(accountId, ctx);

  // A split comes back whole or not at all
  const blocked = new Map<string, SkipReason>();
  const block = (r: TxRow, reason: SkipReason) => {
    const root = r.parentTransactionId ?? r.id;
    if (!blocked.has(root)) blocked.set(root, reason);
  };
  for (const r of snapshot.rows) {
    if (taken.has(r.id)) block(r, 'exists');
    else if (!liveAccounts.has(r.accountId)) block(r, 'not_found');
    else if (currencyChanged(r.accountId)) block(r, 'currency_changed');
  }
  const toRestore = snapshot.rows.filter((r) => !blocked.has(r.parentTransactionId ?? r.id));
  for (const r of snapshot.rows) {
    const reason = !r.parentTransactionId && blocked.get(r.id);
    if (reason) skipped.push({ id: r.id, reason });
  }
  const restoredIds = new Set(toRestore.map((r) => r.id));
  const restoredById = byId(toRestore);
  const currentPartners = byId(rowsIn(snapshot.partners.map((p) => p.id)));
  // A partner is linked back only if it's still there, still unlinked, and as it is now could
  // still be the other side of the restored row (same checks as linking a transfer by hand)
  const relink = snapshot.partners.filter((p) => {
    const now = currentPartners.get(p.id);
    const restored = p.transferTransactionId ? restoredById.get(p.transferTransactionId) : null;
    return (
      now &&
      !now.transferTransactionId &&
      restored &&
      !pairProblem(restored, now, (accountId) => accountCurrency(accountId, ctx))
    );
  });
  const relinked = new Set(relink.map((p) => p.id));

  db.transaction((tx) => {
    for (const r of toRestore) {
      const transferOk =
        !r.transferTransactionId ||
        restoredIds.has(r.transferTransactionId) ||
        relinked.has(r.transferTransactionId);
      tx.insert(transactions)
        .values({
          ...r,
          categoryId: r.categoryId && liveCategories.has(r.categoryId) ? r.categoryId : null,
          payeeId: r.payeeId && livePayees.has(r.payeeId) ? r.payeeId : null,
          scheduleId: r.scheduleId && liveSchedules.has(r.scheduleId) ? r.scheduleId : null,
          transferTransactionId: transferOk ? r.transferTransactionId : null,
        })
        .run();
    }
    for (const p of relink) {
      tx.update(transactions)
        .set({
          transferTransactionId: p.transferTransactionId,
          // A transfer has no category, as when it's linked by hand
          categoryId: null,
          payeeId: p.payeeId && livePayees.has(p.payeeId) ? p.payeeId : null,
          payeeName: p.payeeName,
        })
        .where(inArray(transactions.id, [p.id]))
        .run();
    }
    const occNow = byId(
      snapshot.occurrences.length
        ? tx
            .select()
            .from(scheduleOccurrences)
            .where(
              inArray(
                scheduleOccurrences.id,
                snapshot.occurrences.map((o) => o.id),
              ),
            )
            .all()
        : [],
    );
    for (const o of snapshot.occurrences) {
      const now = occNow.get(o.id);
      if (!now || now.matchedTransactionId || !o.matchedTransactionId) continue;
      if (!restoredIds.has(o.matchedTransactionId)) continue;
      tx.update(scheduleOccurrences)
        .set({
          status: o.status,
          matchedTransactionId: o.matchedTransactionId,
          matchType: o.matchType,
          matchConfidence: o.matchConfidence,
          paidAt: o.paidAt,
        })
        .where(inArray(scheduleOccurrences.id, [o.id]))
        .run();
    }
    refreshMainAmounts([...restoredIds, ...relinked]);
  });

  return {
    restored: toRestore.filter((r) => !r.parentTransactionId).map((r) => r.id),
    skipped,
  };
}
