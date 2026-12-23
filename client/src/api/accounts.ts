import { apiFetch } from './client';
import type { Account, AccountType } from '../types';
import type { ImportSettings } from '../utils/csv';

export const getAccounts = () => apiFetch<Account[]>('/accounts');

/** A closed account, as much as its transactions need: no balance or settings */
export type ClosedAccount = Pick<Account, 'id' | 'name' | 'type' | 'logo' | 'closedAt'> & {
  /** ISO 4217; null = the budget's */
  currency: string | null;
};

export const getClosedAccounts = () => apiFetch<ClosedAccount[]>('/accounts?closed=true');

export const createAccount = (data: {
  name: string;
  type: AccountType;
  startingBalance: number;
  isOffBudget?: number;
  /** ISO 4217; left out = the budget's */
  currency?: string | null;
}) => apiFetch<Account>('/accounts', { method: 'POST', body: JSON.stringify(data) });

export const updateAccount = (
  id: string,
  data: Partial<{
    name: string;
    type: AccountType;
    startingBalance: number;
    isOffBudget: number;
    logo: string | null;
    closedAt: null;
    currency: string | null;
  }>,
) => apiFetch<Account>(`/accounts/${id}`, { method: 'PUT', body: JSON.stringify(data) });

export const closeAccount = (id: string) => apiFetch<void>(`/accounts/${id}`, { method: 'DELETE' });

export const reorderAccounts = (ids: string[]) =>
  apiFetch<{ ok: boolean }>('/accounts/reorder', { method: 'PUT', body: JSON.stringify({ ids }) });

export const getBalancesAgo = () => apiFetch<Record<string, number>>('/accounts/balances-ago');

/**
 * How this account's bank writes CSV files, from the last import, and the account number of the
 * last bank statement imported into it (null before the first)
 */
export const getImportSettings = (id: string) =>
  apiFetch<{ settings: ImportSettings | null; statementAccount: string | null }>(
    `/accounts/${id}/import-settings`,
  );

export const saveImportSettings = (id: string, settings: ImportSettings) =>
  apiFetch<{ settings: ImportSettings }>(`/accounts/${id}/import-settings`, {
    method: 'PUT',
    body: JSON.stringify(settings),
  });

export const saveStatementAccount = (id: string, account: string) =>
  apiFetch<{ statementAccount: string }>(`/accounts/${id}/statement-account`, {
    method: 'PUT',
    body: JSON.stringify({ account }),
  });
