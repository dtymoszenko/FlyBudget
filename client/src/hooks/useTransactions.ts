import { useQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import * as txApi from '../api/transactions';
import { useUndoStore, type UndoCommand } from '../store/undoStore';
import { skippedSummary } from '../utils/selection';
import type { Transaction, TransactionQueryParams } from '../types';

function findTxInCache(qc: QueryClient, id: string): Transaction | undefined {
  const caches = qc.getQueriesData<Transaction[]>({ queryKey: ['transactions'] });
  for (const [, data] of caches) {
    const found = data?.find((t) => t.id === id);
    if (found) return found;
  }
}

export function useTransactions(params: TransactionQueryParams = {}) {
  return useQuery({
    queryKey: ['transactions', params],
    queryFn: () => txApi.getTransactions(params),
  });
}

export function useCreateTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: txApi.createTransaction,
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ['transactions'] });
      qc.invalidateQueries({ queryKey: ['accounts'] });
      useUndoStore.getState().push({
        description: `Create transaction`,
        undo: async () => {
          await txApi.deleteTransaction(created.id);
          qc.invalidateQueries({ queryKey: ['transactions'] });
          qc.invalidateQueries({ queryKey: ['accounts'] });
        },
        redo: async () => {
          await txApi.createTransaction({
            accountId: created.accountId,
            date: created.date,
            amount: created.amount,
            payeeId: created.payeeId,
            payeeName: created.payeeName,
            categoryId: created.categoryId,
            notes: created.notes,
          });
          qc.invalidateQueries({ queryKey: ['transactions'] });
          qc.invalidateQueries({ queryKey: ['accounts'] });
        },
      });
    },
  });
}

export function useUpdateTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      data,
    }: {
      id: string;
      data: Parameters<typeof txApi.updateTransaction>[1];
    }) => txApi.updateTransaction(id, data),
    onMutate: async ({ id }) => {
      return { old: findTxInCache(qc, id) };
    },
    onSuccess: (_, { id, data }, ctx) => {
      qc.invalidateQueries({ queryKey: ['transactions'] });
      qc.invalidateQueries({ queryKey: ['accounts'] });
      if (!ctx?.old) return;
      const snapshot = ctx.old;
      useUndoStore.getState().push({
        description: `Edit transaction`,
        undo: async () => {
          await txApi.updateTransaction(id, {
            accountId: snapshot.accountId,
            date: snapshot.date,
            amount: snapshot.amount,
            payeeId: snapshot.payeeId,
            payeeName: snapshot.payeeName,
            categoryId: snapshot.categoryId,
            notes: snapshot.notes,
          });
          qc.invalidateQueries({ queryKey: ['transactions'] });
          qc.invalidateQueries({ queryKey: ['accounts'] });
        },
        redo: async () => {
          await txApi.updateTransaction(id, data);
          qc.invalidateQueries({ queryKey: ['transactions'] });
          qc.invalidateQueries({ queryKey: ['accounts'] });
        },
      });
    },
  });
}

/** The parts a split has now, as they're sent back to the server */
const partsOf = (tx: Transaction): txApi.SplitItem[] =>
  (tx.children ?? []).map((c) => ({ categoryId: c.categoryId, amount: c.amount, notes: c.notes }));

export function useSetTransactionSplits() {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['transactions'] });
    qc.invalidateQueries({ queryKey: ['accounts'] });
  };
  return useMutation({
    mutationFn: ({ id, splits }: { id: string; splits: txApi.SplitItem[] }) =>
      txApi.setTransactionSplits(id, splits),
    onMutate: async ({ id }) => ({ old: findTxInCache(qc, id) }),
    onSuccess: (_, { id, splits }, ctx) => {
      refresh();
      if (!ctx?.old) return;
      const snapshot = ctx.old;
      useUndoStore.getState().push({
        description: splits.length ? 'Split transaction' : 'Unsplit transaction',
        undo: async () => {
          await txApi.setTransactionSplits(id, snapshot.isParent === 1 ? partsOf(snapshot) : []);
          if (snapshot.isParent !== 1 && snapshot.categoryId) {
            await txApi.updateTransaction(id, { categoryId: snapshot.categoryId });
          }
          refresh();
        },
        redo: async () => {
          await txApi.setTransactionSplits(id, splits);
          refresh();
        },
      });
    },
  });
}

export function useDeleteTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => {
      const snapshot = findTxInCache(qc, id);
      return txApi.deleteTransaction(id).then(() => snapshot);
    },
    onSuccess: (snapshot) => {
      qc.invalidateQueries({ queryKey: ['transactions'] });
      qc.invalidateQueries({ queryKey: ['accounts'] });
      if (!snapshot) return;
      useUndoStore.getState().push({
        description: `Delete transaction`,
        undo: async () => {
          await txApi.createTransaction({
            accountId: snapshot.accountId,
            date: snapshot.date,
            amount: snapshot.amount,
            payeeId: snapshot.payeeId,
            payeeName: snapshot.payeeName,
            categoryId: snapshot.categoryId,
            notes: snapshot.notes,
          });
          qc.invalidateQueries({ queryKey: ['transactions'] });
          qc.invalidateQueries({ queryKey: ['accounts'] });
        },
        redo: async () => {
          // Can't delete same id (new one was created), just re-delete latest
          // For simplicity, redo of delete is not supported after undo
          qc.invalidateQueries({ queryKey: ['transactions'] });
        },
      });
    },
  });
}

export function useReconcileAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      accountId,
      transactionIds,
      reconciled,
    }: {
      accountId: string;
      transactionIds: string[];
      /** false unlocks them again */
      reconciled?: boolean;
    }) => txApi.reconcileAccount(accountId, transactionIds, reconciled),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['transactions'] });
      qc.invalidateQueries({ queryKey: ['accounts'] });
    },
  });
}

export function useCreateTransfer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: txApi.createTransfer,
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ['transactions'] });
      qc.invalidateQueries({ queryKey: ['accounts'] });
      const ids = created.map((t) => t.id);
      useUndoStore.getState().push({
        description: `Create transfer`,
        undo: async () => {
          for (const id of ids) await txApi.deleteTransaction(id);
          qc.invalidateQueries({ queryKey: ['transactions'] });
          qc.invalidateQueries({ queryKey: ['accounts'] });
        },
        redo: async () => {
          if (created.length >= 2) {
            await txApi.createTransfer({
              fromAccountId: created[0].accountId,
              toAccountId: created[1].accountId,
              date: created[0].date,
              amount: Math.abs(created[0].amount),
              notes: created[0].notes,
            });
          }
          qc.invalidateQueries({ queryKey: ['transactions'] });
          qc.invalidateQueries({ queryKey: ['accounts'] });
        },
      });
    },
  });
}

export function useImportConfirm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ accountId, rows }: { accountId: string; rows: txApi.ImportRow[] }) =>
      txApi.importConfirm(accountId, rows),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['transactions'] });
      qc.invalidateQueries({ queryKey: ['accounts'] });
    },
  });
}

const plural = (n: number) => `${n} ${n === 1 ? 'transaction' : 'transactions'}`;

/** A batch's answer, with the undo entry it added (null if nothing changed) */
export type WithUndo<T> = T & { command: UndoCommand | null };

/**
 * Gives many transactions one category in one request. One undo entry puts each one's previous
 * category back; the list refreshes once. Undo and redo act only on rows the last step
 * actually changed, and say which were skipped.
 */
export function useBatchSetCategory() {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['transactions'] });
    qc.invalidateQueries({ queryKey: ['accounts'] });
  };
  return useMutation({
    mutationFn: async ({
      ids,
      categoryId,
    }: {
      ids: string[];
      categoryId: string | null;
    }): Promise<WithUndo<txApi.BatchSetCategoryResult>> => {
      const result = await txApi.batchSetCategory(ids.map((id) => ({ id, categoryId })));
      if (!result.updated.length) return { ...result, command: null };
      const previous = new Map(result.before.map((b) => [b.id, b.categoryId]));
      // The rows the last step changed: only those are undone or redone next
      let changed = result.updated;
      const command: UndoCommand = {
        description: `Change the category of ${plural(result.updated.length)}`,
        undo: async () => {
          if (!changed.length) return;
          const r = await txApi.batchSetCategory(
            changed.map((id) => ({ id, categoryId: previous.get(id) ?? null })),
          );
          changed = r.updated;
          refresh();
          return skippedSummary(r.skipped);
        },
        redo: async () => {
          if (!changed.length) return;
          const r = await txApi.batchSetCategory(changed.map((id) => ({ id, categoryId })));
          for (const b of r.before) previous.set(b.id, b.categoryId);
          changed = r.updated;
          refresh();
          return skippedSummary(r.skipped);
        },
      };
      return { ...result, command };
    },
    onSuccess: (result) => {
      refresh();
      if (result.command) useUndoStore.getState().push(result.command);
    },
  });
}

/**
 * Deletes many transactions in one request. One undo entry brings them back with their ids,
 * split parts, transfer links and paid schedule occurrences, as far as those are still there;
 * the list refreshes once. Rows that couldn't be brought back are named, and aren't deleted
 * again by redo.
 */
export function useBatchDelete() {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['transactions'] });
    qc.invalidateQueries({ queryKey: ['accounts'] });
    // Paid occurrences and suggestions change with the transactions (see useSchedules)
    qc.invalidateQueries({ queryKey: ['schedules'] });
    qc.invalidateQueries({ queryKey: ['schedule-occurrences'] });
    qc.invalidateQueries({ queryKey: ['schedule-summary'] });
    qc.invalidateQueries({ queryKey: ['match-suggestions'] });
  };
  return useMutation({
    mutationFn: async (ids: string[]): Promise<WithUndo<txApi.BatchDeleteResult>> => {
      const result = await txApi.batchDelete(ids);
      if (!result.deleted.length) return { ...result, command: null };
      // Redo deletes the ids undo gave back, with a fresh snapshot
      let snapshot = result.snapshot;
      let changed = result.deleted;
      const command: UndoCommand = {
        description: `Delete ${plural(result.deleted.length)}`,
        undo: async () => {
          const r = await txApi.batchRestore(snapshot);
          changed = r.restored;
          refresh();
          return skippedSummary(r.skipped);
        },
        redo: async () => {
          const r = changed.length
            ? await txApi.batchDelete(changed)
            : { deleted: [], skipped: [], snapshot };
          snapshot = r.snapshot;
          changed = r.deleted;
          refresh();
          return skippedSummary(r.skipped);
        },
      };
      return { ...result, command };
    },
    onSuccess: (result) => {
      refresh();
      if (result.command) useUndoStore.getState().push(result.command);
    },
  });
}
