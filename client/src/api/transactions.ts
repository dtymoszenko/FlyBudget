import { apiFetch } from './client';
import type {
  Transaction,
  TransactionQueryParams,
  ImportPreviewRow,
  TransferLinkResult,
  TransferSuggestion,
} from '../types';

export interface SplitItem {
  categoryId: string | null;
  amount: number;
  notes?: string | null;
}

export interface CreateTransactionData {
  /** Chosen on this device so a resend can't create it twice (see utils/offline.ts) */
  id?: string;
  accountId: string;
  date: string;
  amount: number;
  payeeId?: string | null;
  payeeName?: string | null;
  categoryId?: string | null;
  notes?: string | null;
  splits?: SplitItem[];
  /** A balance correction (reconciliation, "Update value"): left out of income and spending */
  adjustment?: boolean;
}

export interface CreateTransferData {
  id?: string;
  fromAccountId: string;
  toAccountId: string;
  date: string;
  /** In the sending account's currency */
  amount: number;
  /**
   * What arrived, in the receiving account's currency, when the two differ (left out: the
   * day's rate)
   */
  toAmount?: number;
  notes?: string | null;
}

export interface ImportRow {
  date: string;
  amount: number;
  payeeName?: string | null;
  notes?: string | null;
  importedId: string;
}

export function getTransactions(params: TransactionQueryParams = {}) {
  const q = new URLSearchParams();
  if (params.accountId) q.set('account_id', params.accountId);
  if (params.month) q.set('month', params.month);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  if (params.categoryIds?.length) q.set('category_ids', params.categoryIds.join(','));
  else if (params.categoryId) q.set('category_id', params.categoryId);
  if (params.categoryGroupId) q.set('category_group_id', params.categoryGroupId);
  if (params.uncategorized) q.set('uncategorized', '1');
  if (params.search) q.set('search', params.search);
  if (params.reconciled !== undefined) q.set('reconciled', String(params.reconciled));
  if (params.limit) q.set('limit', String(params.limit));
  if (params.offset) q.set('offset', String(params.offset));
  const qs = q.toString();
  return apiFetch<Transaction[]>(`/transactions${qs ? `?${qs}` : ''}`);
}

export const createTransaction = (data: CreateTransactionData) =>
  apiFetch<Transaction>('/transactions', { method: 'POST', body: JSON.stringify(data) });

export const updateTransaction = (
  id: string,
  // mainAmount: what it's worth in the budget's currency, typed in (null = the day's rate)
  data: Partial<CreateTransactionData> & { mainAmount?: number | null },
) => apiFetch<Transaction>(`/transactions/${id}`, { method: 'PUT', body: JSON.stringify(data) });

/** Split an existing transaction, change its parts, or with no parts make it whole again */
export const setTransactionSplits = (id: string, splits: SplitItem[]) =>
  apiFetch<Transaction>(`/transactions/${id}/splits`, {
    method: 'PUT',
    body: JSON.stringify({ splits }),
  });

export const deleteTransaction = (id: string) =>
  apiFetch<void>(`/transactions/${id}`, { method: 'DELETE' });

/** Locks these transactions as reconciled, or with `reconciled: false` unlocks them again */
export const reconcileAccount = (accountId: string, transactionIds: string[], reconciled = true) =>
  apiFetch<{ reconciled: number }>(`/accounts/${accountId}/reconcile`, {
    method: 'PUT',
    body: JSON.stringify({ transactionIds, reconciled }),
  });

export const createTransfer = (data: CreateTransferData) =>
  apiFetch<Transaction[]>('/transactions/transfer', { method: 'POST', body: JSON.stringify(data) });

export const getTransferSuggestions = (accountId?: string) =>
  apiFetch<TransferSuggestion[]>(
    `/transactions/transfers/suggestions${accountId ? `?account_id=${encodeURIComponent(accountId)}` : ''}`,
  );

/** Two existing transactions become the two sides of one transfer */
export const linkTransfer = (transactionId: string, otherTransactionId: string) =>
  apiFetch<TransferLinkResult>('/transactions/transfers/link', {
    method: 'POST',
    body: JSON.stringify({ transactionId, otherTransactionId }),
  });

/** Never suggest these two as a transfer again */
export const dismissTransferSuggestion = (transactionId: string, otherTransactionId: string) =>
  apiFetch<{ ok: true }>('/transactions/transfers/dismiss', {
    method: 'POST',
    body: JSON.stringify({ transactionId, otherTransactionId }),
  });

/** "Transfer: account" on an existing transaction: links its match there, or creates it */
export const transferToAccount = (id: string, accountId: string) =>
  apiFetch<TransferLinkResult>(`/transactions/${id}/transfer`, {
    method: 'POST',
    body: JSON.stringify({ accountId }),
  });

/**
 * "Not a transfer": both sides become ordinary transactions again. Undo passes
 * `dismiss: false` so the pair is suggested again.
 */
export const unlinkTransfer = (id: string, opts: { dismiss?: boolean } = {}) =>
  apiFetch<[Transaction, Transaction | null]>(`/transactions/${id}/unlink-transfer`, {
    method: 'POST',
    body: JSON.stringify(opts),
  });

export const importPreview = (accountId: string, rows: ImportRow[]) =>
  apiFetch<ImportPreviewRow[]>('/transactions/import/preview', {
    method: 'POST',
    body: JSON.stringify({ accountId, rows }),
  });

export const importConfirm = (accountId: string, rows: ImportRow[]) =>
  apiFetch<{ imported: number; skipped: number }>('/transactions/import/confirm', {
    method: 'POST',
    body: JSON.stringify({ accountId, rows }),
  });

// Group actions on many transactions (POST /transactions/batch): one request and one database
// transaction, answered per row with what was done and what was skipped, and why.

/** Why the server left a transaction alone */
export type BatchSkipReason =
  'not_found' | 'reconciled' | 'split' | 'transfer' | 'exists' | 'currency_changed';
export interface BatchSkipped {
  id: string;
  reason: BatchSkipReason;
}

export interface BatchSetCategoryResult {
  updated: string[];
  skipped: BatchSkipped[];
  /** Each updated transaction's previous category: what undo sends back */
  before: { id: string; categoryId: string | null }[];
}

/** What a batch delete took away (rows as stored), sent back as is to undo it */
export interface DeletedSnapshot {
  rows: unknown[];
  partners: unknown[];
  occurrences: unknown[];
  accounts: unknown[];
}

export interface BatchDeleteResult {
  deleted: string[];
  skipped: BatchSkipped[];
  snapshot: DeletedSnapshot;
}

const batch = <T>(body: unknown) =>
  apiFetch<T>('/transactions/batch', { method: 'POST', body: JSON.stringify(body) });

export const batchSetCategory = (items: { id: string; categoryId: string | null }[]) =>
  batch<BatchSetCategoryResult>({ action: 'setCategory', items });

export const batchDelete = (ids: string[]) => batch<BatchDeleteResult>({ action: 'delete', ids });

export const batchRestore = (snapshot: DeletedSnapshot) =>
  batch<{ restored: string[]; skipped: BatchSkipped[] }>({ action: 'restore', snapshot });
