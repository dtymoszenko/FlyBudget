import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import { Plus, Receipt, SearchX, Upload, Link2, ChevronDown } from 'lucide-react';
import { useTransactions, useBatchDelete, useBatchSetCategory } from '../../hooks/useTransactions';
import { useCanSave } from '../../hooks/useConnection';
import { useUndoStore, type UndoCommand } from '../../store/undoStore';
import { ApiError } from '../../api/client';
import {
  batchSummary,
  CHECKBOX_CLASS,
  clickSelection,
  countTransactions,
  keepShown,
  MAX_BATCH_SIZE,
  selectAllState,
} from '../../utils/selection';
import { useCategories } from '../../hooks/useCategories';
import { usePayees } from '../../hooks/usePayees';
import { useAccounts, useClosedAccounts } from '../../hooks/useAccounts';
import { TransactionFilters, DEFAULT_FILTERS, filtersToParams } from './TransactionFilters';
import { TransactionFormRow } from './TransactionFormRow';
import { TransactionRow } from './TransactionRow';
import { TransactionCard } from './TransactionCard';
import { WaitingTransactions } from './WaitingTransactions';
import { TransferSuggestions } from './TransferSuggestions';
import { EditCategoryModal } from './EditCategoryModal';
import { DeleteTransactionsModal } from './DeleteTransactionsModal';
import RowMenu, { type RowMenuItem } from '../ui/RowMenu';
import { Modal } from '../ui/Modal';
import { useIsPhone } from '../../hooks/useIsPhone';
import { TransactionDetailPanel } from './TransactionDetailPanel';
import { ImportModal } from './ImportModal';
import { Button, ButtonLink } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { useOpenFromLink } from '../../hooks/useOpenFromLink';
import { docsUrl } from '../../utils/project';
import { useAddTransaction } from '../../hooks/useOffline';
import { formatCurrency } from '../../utils/currency';
import { transactionValue } from '../../utils/accountMoney';
import { formatMoney } from '../../utils/currency';
import { useAccountCurrency, useBudgetCurrency } from '../../hooks/useCurrency';
import type { FilterState } from './TransactionFilters';
import type { CategoryGroup } from '../../types';
import type { CreateTransactionData } from '../../api/transactions';
import { formatDay, formatDayLong } from '../../utils/dates';

/** Rows drawn at a time: every match is loaded, but drawing thousands at once is slow */
const ROWS_PER_PAGE = 300;

interface Props {
  accountId?: string;
  categoryId?: string;
  categoryIds?: string[];
  categoryGroupId?: string;
  uncategorized?: boolean;
  from?: string;
  to?: string;
  month?: string;
  onClearMonth?: () => void;
  overlayDetail?: boolean;
  /** All Transactions: opens the add-transaction dialog from the empty state */
  onAddTransaction?: () => void;
  /** All Transactions: the one account to show, closed ones too (null = all of them) */
  accountFilter?: string | null;
  /** Shows the account picker; the page keeps the choice (in its address) */
  onAccountFilterChange?: (accountId: string | null) => void;
}

export function TransactionTable({
  accountId,
  categoryId,
  categoryIds,
  categoryGroupId,
  uncategorized,
  from,
  to,
  month,
  onClearMonth,
  overlayDetail,
  onAddTransaction,
  accountFilter = null,
  onAccountFilterChange,
}: Props) {
  const { data: closedAccounts = [] } = useClosedAccounts();
  const showsClosedAccount = !!accountFilter && closedAccounts.some((a) => a.id === accountFilter);
  const [filters, setFilters] = useState<FilterState>(() => ({
    ...DEFAULT_FILTERS,
    datePreset:
      categoryId || categoryIds?.length || categoryGroupId || showsClosedAccount
        ? 'all'
        : DEFAULT_FILTERS.datePreset,
  }));
  // After a reload the closed accounts load later than the first render: then a closed account
  // still opens on All Time, unless a period was picked meanwhile
  const periodPicked = useRef(false);
  useEffect(() => {
    if (showsClosedAccount && !periodPicked.current) {
      setFilters((f) => ({ ...f, datePreset: 'all' }));
    }
  }, [showsClosedAccount]);
  const [showAdd, setShowAdd] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [showImport, setShowImport] = useState(false);
  // Ticked rows for group actions, and the row the next shift-click ranges from
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set<string>());
  const [anchorId, setAnchorId] = useState<string | null>(null);
  const [showEditCategoryModal, setShowEditCategoryModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [actionResult, setActionResult] = useState<{
    message: string;
    tone: 'done' | 'error';
    /** The undo entry the action added: Undo is offered while it's still the latest one */
    command: UndoCommand | null;
  } | null>(null);

  const batchSetCategory = useBatchSetCategory();
  const batchDelete = useBatchDelete();
  const canSave = useCanSave();
  const undo = useUndoStore((st) => st.undo);
  const latestUndo = useUndoStore((st) => st.undoStack[st.undoStack.length - 1] ?? null);
  const queryClient = useQueryClient();

  const showAccountCol = !accountId;
  // Whose transactions are listed: this register's account, or the one picked in the filters
  const listedAccountId = accountId ?? accountFilter ?? undefined;

  const params = useMemo(() => {
    const base = filtersToParams(filters, listedAccountId);
    if (categoryIds?.length) base.categoryIds = categoryIds;
    else if (categoryId && !base.categoryId) base.categoryId = categoryId;
    if (categoryGroupId) base.categoryGroupId = categoryGroupId;
    if (uncategorized) {
      delete base.categoryId;
      delete base.categoryIds;
      base.uncategorized = true;
    }
    if (from) base.from = from;
    if (to) base.to = to;
    if (month) {
      delete base.from;
      delete base.to;
      base.month = month;
    }
    return base;
  }, [
    filters,
    listedAccountId,
    categoryId,
    categoryIds,
    categoryGroupId,
    uncategorized,
    from,
    to,
    month,
  ]);
  const { data: transactions = [], isLoading } = useTransactions(params);
  // Whether there are any transactions at all here, to tell "nothing yet" from "filtered out"
  const scoped = Boolean(
    categoryId || categoryIds?.length || categoryGroupId || uncategorized || month || from || to,
  );
  const { data: anyTransactions = [] } = useTransactions(
    accountId ? { accountId, limit: 1 } : { limit: 1 },
  );
  const isFirstRun = !scoped && anyTransactions.length === 0;
  const filtersChanged =
    filters.search !== DEFAULT_FILTERS.search ||
    filters.categoryId !== DEFAULT_FILTERS.categoryId ||
    !!accountFilter;
  const { data: groups = [] } = useCategories();
  const { data: payees = [] } = usePayees();
  const { data: accounts = [] } = useAccounts();

  const newTx = useAddTransaction();
  const startAdd = () => {
    setShowAdd(true);
    setDetailId(null);
  };
  useOpenFromLink('import', () => accountId && setShowImport(true));
  useOpenFromLink('add', () => accountId && startAdd());
  // Phones: cards instead of rows, the entry form in a sheet, and details full screen
  const isPhone = useIsPhone();
  const overlay = overlayDetail || isPhone;

  const categoryMap = useMemo(() => {
    const map = new Map<string, { name: string; icon: string | null }>();
    for (const g of groups as CategoryGroup[]) {
      for (const c of g.categories) map.set(c.id, { name: c.name, icon: c.icon });
    }
    return map;
  }, [groups]);

  // Offered as "Transfer: name" when categorizing a transaction
  const transferAccounts = useMemo(() => accounts.filter((a) => !a.closedAt), [accounts]);

  // Closed accounts too: their transactions stay, and still say which account they came from
  const accountInfoMap = useMemo(
    () =>
      new Map(
        [...closedAccounts, ...accounts].map((a) => [
          a.id,
          {
            name: a.closedAt ? `${a.name} (closed)` : a.name,
            type: a.type,
            logo: a.logo,
            closed: !!a.closedAt,
          },
        ]),
      ),
    [accounts, closedAccounts],
  );

  const selectedTx = useMemo(
    () => (detailId ? (transactions.find((tx) => tx.id === detailId) ?? null) : null),
    [detailId, transactions],
  );

  const [panelMounted, setPanelMounted] = useState(false);
  const [panelVisible, setPanelVisible] = useState(false);
  const panelTxRef = useRef<typeof selectedTx>(null);

  if (selectedTx) panelTxRef.current = selectedTx;
  const panelTx = selectedTx ?? panelTxRef.current;

  const hasSelectedTx = !!selectedTx;
  useEffect(() => {
    if (hasSelectedTx) {
      setPanelMounted(true);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => setPanelVisible(true));
      });
    } else {
      setPanelVisible(false);
    }
  }, [hasSelectedTx]);

  const handlePanelTransitionEnd = useCallback(() => {
    if (!panelVisible) {
      setPanelMounted(false);
      panelTxRef.current = null;
    }
  }, [panelVisible]);

  // Day totals: one account's register adds its own amounts (in its currency); all accounts
  // together add their values in the budget's currency
  const ownCurrency = useAccountCurrency()(accountId);
  const budgetCurrency = useBudgetCurrency();
  const dayAmount = (t: (typeof transactions)[number]) =>
    accountId ? t.amount : transactionValue(t);
  const groupedByDate = useMemo(() => {
    const result: Array<{ date: string; txs: typeof transactions; total: number }> = [];
    let currentDate = '';
    let currentTxs: typeof transactions = [];

    for (const tx of transactions) {
      if (tx.date !== currentDate) {
        if (currentTxs.length > 0) {
          result.push({
            date: currentDate,
            txs: currentTxs,
            total: currentTxs.reduce((sum, t) => sum + Math.abs(dayAmount(t)), 0),
          });
        }
        currentDate = tx.date;
        currentTxs = [tx];
      } else {
        currentTxs.push(tx);
      }
    }

    if (currentTxs.length > 0) {
      result.push({
        date: currentDate,
        txs: currentTxs,
        total: currentTxs.reduce((sum, t) => sum + Math.abs(dayAmount(t)), 0),
      });
    }

    return result;
  }, [transactions, accountId]);

  // How many rows to draw, back to one page whenever the filters change
  const [shown, setShown] = useState({ params, rows: ROWS_PER_PAGE });
  const shownRows = shown.params === params ? shown.rows : ROWS_PER_PAGE;
  // Whole days only, so a day's total always matches the rows under it
  const visibleGroups = useMemo(() => {
    const result: typeof groupedByDate = [];
    let rows = 0;
    for (const group of groupedByDate) {
      if (rows >= shownRows) break;
      result.push(group);
      rows += group.txs.length;
    }
    return result;
  }, [groupedByDate, shownRows]);
  const hiddenRows = transactions.length - visibleGroups.reduce((sum, g) => sum + g.txs.length, 0);

  // Group actions work on the rows drawn on screen (not on phones): a row that a filter, the
  // search or "Show more" hides is unselected at once, so it's never changed unseen
  const shownIds = useMemo(
    () => (isPhone ? [] : visibleGroups.flatMap((g) => g.txs.map((t) => t.id))),
    [visibleGroups, isPhone],
  );
  const shownSet = useMemo(() => new Set(shownIds), [shownIds]);
  // While another search or period loads, the list is empty for a moment: that hides nothing
  const selection = isLoading ? selectedIds : keepShown(selectedIds, shownSet);
  useEffect(() => {
    if (isLoading) return;
    // Forget hidden rows too, so they don't come back ticked when shown again
    setSelectedIds((prev) => keepShown(prev, shownSet));
    setAnchorId((prev) => (prev && shownSet.has(prev) ? prev : null));
  }, [shownSet, isLoading]);
  const allState = selectAllState(selection, shownIds);
  const busy = batchSetCategory.isPending || batchDelete.isPending;

  function handleCheck(txId: string, shift: boolean) {
    setSelectedIds(clickSelection(selection, shownIds, anchorId, txId, shift));
    setAnchorId(txId);
  }
  function toggleAll() {
    setSelectedIds(allState === 'all' ? new Set<string>() : new Set(shownIds));
    setAnchorId(null);
  }
  function clearSelection() {
    setSelectedIds(new Set<string>());
    setAnchorId(null);
  }

  // The result of the last group action, until the next one or 8 seconds
  useEffect(() => {
    if (!actionResult) return;
    const t = setTimeout(() => setActionResult(null), 8000);
    return () => clearTimeout(t);
  }, [actionResult]);

  /** Runs on the rows ticked when it starts; rows ticked meanwhile stay ticked */
  async function runBatch(
    action: (ids: string[]) => Promise<{ message: string; command: UndoCommand | null }>,
  ) {
    const ids = [...selection];
    // Nothing to send, or more than one request takes (the server would refuse it)
    if (ids.length === 0 || ids.length > MAX_BATCH_SIZE) return;
    setActionResult(null);
    try {
      const { message, command } = await action(ids);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
      setActionResult({ message, tone: 'done', command });
    } catch (e) {
      // The server answered with an error: the batch ran in one database transaction, so
      // nothing changed. Otherwise the answer was lost and the batch may have run anyway.
      if (e instanceof ApiError) {
        setActionResult({
          message: `Nothing was changed: ${e.message}`,
          tone: 'error',
          command: null,
        });
        return;
      }
      for (const key of [
        'transactions',
        'accounts',
        'schedules',
        'schedule-occurrences',
        'schedule-summary',
        'match-suggestions',
      ]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      setActionResult({
        message:
          "FlyBudget didn't answer, so it isn't known whether this was done. Check the list before trying again.",
        tone: 'error',
        command: null,
      });
    }
  }

  const handleBatchEditCategory = (categoryId: string | null) =>
    runBatch(async (ids) => {
      const result = await batchSetCategory.mutateAsync({ ids, categoryId });
      const n = result.updated.length;
      const done = categoryId
        ? `${countTransactions(n)} moved to ${categoryMap.get(categoryId)?.name ?? 'the category'}`
        : `${countTransactions(n)} uncategorized`;
      return { message: batchSummary(done, result.skipped), command: result.command };
    });

  const handleBatchDelete = () =>
    runBatch(async (ids) => {
      const result = await batchDelete.mutateAsync(ids);
      return {
        message: batchSummary(
          `Deleted ${countTransactions(result.deleted.length)}`,
          result.skipped,
        ),
        command: result.command,
      };
    });

  const groupActionItems: RowMenuItem[] = [
    { label: 'Edit category', onClick: () => setShowEditCategoryModal(true) },
    { label: 'Clear selection', onClick: clearSelection, divider: true },
    { label: 'Delete', danger: true, onClick: () => setShowDeleteModal(true) },
  ];
  const tooMany = selection.size > MAX_BATCH_SIZE;
  const groupActionsDisabled = selection.size === 0 || tooMany || busy || !canSave || isLoading;

  function handleCreate(data: CreateTransactionData) {
    if (data.categoryId?.startsWith('transfer:') && accountId) {
      const otherId = data.categoryId.slice('transfer:'.length);
      // An outflow sends money to the other account, an inflow brings it in from there
      const outflow = data.amount < 0;
      newTx.add(
        {
          kind: 'transfer',
          data: {
            fromAccountId: outflow ? accountId : otherId,
            toAccountId: outflow ? otherId : accountId,
            date: data.date,
            amount: Math.abs(data.amount),
            notes: data.notes,
          },
        },
        () => setShowAdd(false),
      );
      return;
    }
    newTx.add({ kind: 'transaction', data }, () => setShowAdd(false));
  }

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <TransactionFilters
        state={filters}
        onChange={(f) => {
          if (month && onClearMonth) onClearMonth();
          if (f.datePreset !== filters.datePreset) periodPicked.current = true;
          setFilters(f);
        }}
        categoryName={filters.categoryId ? categoryMap.get(filters.categoryId)?.name : undefined}
        externalMonth={month}
        externalRange={from && to ? `${formatDay(from)} – ${formatDay(to)}` : undefined}
        accountId={accountFilter}
        onAccountChange={
          onAccountFilterChange &&
          ((id, closed) => {
            onAccountFilterChange(id);
            // A closed account rarely has anything this month: don't open on an empty list
            if (closed) setFilters((f) => ({ ...f, datePreset: 'all' }));
          })
        }
      />
      <div className="px-4 py-2 border-b border-border-light bg-surface flex flex-wrap gap-2 justify-between items-center">
        <div className="flex items-center gap-3 min-w-0">
          {!isPhone && shownIds.length > 0 && (
            <SelectAllCheckbox
              state={allState}
              count={shownIds.length}
              disabled={busy}
              onToggle={toggleAll}
            />
          )}
          <span className="text-xs text-text-tertiary">
            {transactions.length} transactions
            {selection.size > 0 && ` · ${selection.size} selected`}
            {tooMany && ` (at most ${MAX_BATCH_SIZE.toLocaleString()} at a time)`}
          </span>
          {busy && <span className="text-xs text-text-tertiary">Working…</span>}
          <div role="status" aria-live="polite" className="contents">
            {actionResult && (
              <span
                className={`flex items-center gap-2 text-xs font-medium px-2.5 py-1 rounded-md border ${
                  actionResult.tone === 'error'
                    ? 'text-negative bg-negative-subtle border-negative/30'
                    : 'text-brand-700 bg-brand-50 border-brand-200'
                }`}
              >
                {actionResult.message}
                {actionResult.command && actionResult.command === latestUndo && (
                  <button
                    className="underline cursor-pointer hover:text-brand-800"
                    onClick={() => {
                      const { command } = actionResult;
                      setActionResult(null);
                      // Only this action's entry: another change may have been made since
                      const stack = useUndoStore.getState().undoStack;
                      if (stack[stack.length - 1] === command) void undo();
                    }}
                  >
                    Undo
                  </button>
                )}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!isPhone && (
            <RowMenu
              label={`Group actions (${selection.size} selected)`}
              items={groupActionItems}
              disabled={groupActionsDisabled}
              title={
                !canSave
                  ? 'Group actions are paused until FlyBudget reconnects'
                  : tooMany
                    ? `Group actions work on at most ${MAX_BATCH_SIZE.toLocaleString()} transactions at a time`
                    : selection.size === 0
                      ? 'Tick transactions to act on them together'
                      : undefined
              }
              trigger={
                <span className="flex items-center gap-1.5 text-sm">
                  Group actions ({selection.size}) <ChevronDown size={14} />
                </span>
              }
            />
          )}
          {accountId && (
            <>
              <Button variant="secondary" size="sm" onClick={() => setShowImport(true)}>
                <Upload size={13} /> Import CSV
              </Button>
              <Button
                size="sm"
                disabled={!newTx.allowed}
                title={
                  !newTx.allowed
                    ? 'Saving is paused until FlyBudget reconnects'
                    : newTx.onDevice
                      ? 'Saved on this device and sent when FlyBudget reconnects'
                      : undefined
                }
                onClick={startAdd}
              >
                <Plus size={13} /> Add Transaction
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        <div className="flex-1 overflow-y-auto">
          {/* Not in a category or month view: they may not belong there */}
          {!categoryId && !categoryIds?.length && !categoryGroupId && !month && (
            <>
              <WaitingTransactions
                accountId={listedAccountId}
                categoryName={(id) => categoryMap.get(id)?.name}
                accountName={(id) => accountInfoMap.get(id)?.name}
              />
              <TransferSuggestions
                accountId={listedAccountId}
                accountName={(id) => accountInfoMap.get(id)?.name}
              />
            </>
          )}
          {showAdd && accountId && !isPhone && (
            <TransactionFormRow
              accountId={accountId}
              groups={groups as CategoryGroup[]}
              payees={payees}
              accounts={accounts}
              onSave={handleCreate}
              onCancel={() => setShowAdd(false)}
            />
          )}

          {isLoading ? (
            <div className="px-4 py-10 text-center text-sm text-text-tertiary">Loading...</div>
          ) : transactions.length === 0 && (!showAdd || isPhone) ? (
            isFirstRun ? (
              <EmptyState
                icon={<Receipt size={26} />}
                title="No transactions yet"
                description={
                  accountId
                    ? 'Import a CSV file downloaded from your bank, or add transactions by hand as you spend.'
                    : 'Add transactions by hand, import a CSV file from an account page, or connect a bank to bring them in automatically.'
                }
                learnMoreHref={docsUrl('transactions')}
                actions={
                  accountId ? (
                    <>
                      <Button variant="secondary" onClick={() => setShowImport(true)}>
                        <Upload size={14} /> Import a CSV file
                      </Button>
                      <Button disabled={!newTx.allowed} onClick={startAdd}>
                        <Plus size={14} /> Add a transaction
                      </Button>
                    </>
                  ) : (
                    <>
                      <ButtonLink variant="secondary" to="/settings?tab=connections">
                        <Link2 size={14} /> Connect a bank
                      </ButtonLink>
                      {onAddTransaction && (
                        <Button disabled={!newTx.allowed} onClick={onAddTransaction}>
                          <Plus size={14} /> Add a transaction
                        </Button>
                      )}
                    </>
                  )
                }
              />
            ) : (
              <EmptyState
                compact
                icon={<SearchX size={20} />}
                title="No transactions found"
                description={
                  filtersChanged
                    ? 'Nothing matches your search and filters.'
                    : filters.datePreset === 'all'
                      ? 'There are no transactions here.'
                      : 'There are no transactions in this date range.'
                }
                actions={
                  (filtersChanged || filters.datePreset !== 'all') && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setFilters({ ...DEFAULT_FILTERS, datePreset: 'all' });
                        if (accountFilter) onAccountFilterChange?.(null);
                      }}
                    >
                      {filtersChanged ? 'Clear filters' : 'Show all dates'}
                    </Button>
                  )
                }
              />
            )
          ) : (
            <>
              {visibleGroups.map((group) => (
                <div key={group.date}>
                  <div className="flex items-center justify-between px-4 py-2 bg-surface-alt border-b border-border-light">
                    <span className="text-sm font-medium text-text-secondary">
                      {formatDayLong(group.date)}
                    </span>
                    <span
                      className="text-sm font-medium text-text-secondary tabular-nums"
                      title={
                        !accountId && budgetCurrency
                          ? `In ${budgetCurrency}, at each day's rate`
                          : undefined
                      }
                    >
                      {accountId
                        ? formatMoney(group.total, ownCurrency)
                        : formatCurrency(group.total)}
                    </span>
                  </div>

                  {group.txs.map((tx) =>
                    isPhone ? (
                      <TransactionCard
                        key={tx.id}
                        tx={tx}
                        categoryEntry={
                          tx.categoryId ? (categoryMap.get(tx.categoryId) ?? null) : null
                        }
                        payees={payees}
                        accountName={
                          showAccountCol ? accountInfoMap.get(tx.accountId)?.name : undefined
                        }
                        isSelected={detailId === tx.id}
                        onOpenDetail={setDetailId}
                      />
                    ) : (
                      <TransactionRow
                        key={tx.id}
                        tx={tx}
                        categoryEntry={
                          tx.categoryId ? (categoryMap.get(tx.categoryId) ?? null) : null
                        }
                        categoryMap={categoryMap}
                        groups={groups as CategoryGroup[]}
                        payees={payees}
                        accountName={
                          showAccountCol ? accountInfoMap.get(tx.accountId)?.name : undefined
                        }
                        accountType={
                          showAccountCol ? accountInfoMap.get(tx.accountId)?.type : undefined
                        }
                        accountLogo={
                          showAccountCol ? accountInfoMap.get(tx.accountId)?.logo : undefined
                        }
                        accountClosed={accountInfoMap.get(tx.accountId)?.closed}
                        showAccountCol={showAccountCol}
                        isSelected={detailId === tx.id}
                        isChecked={selection.has(tx.id)}
                        onCheck={(shift) => handleCheck(tx.id, shift)}
                        checkDisabled={busy}
                        onOpenDetail={setDetailId}
                        onFilterCategory={(catId) =>
                          setFilters((f) => ({ ...f, categoryId: catId, datePreset: 'all' }))
                        }
                        onFilterSearch={(search) =>
                          setFilters((f) => ({ ...f, search, datePreset: 'all' }))
                        }
                        transferAccounts={transferAccounts}
                      />
                    ),
                  )}
                </div>
              ))}
              {hiddenRows > 0 && (
                <div className="flex flex-col items-center gap-2 px-4 py-6">
                  <span className="text-xs text-text-tertiary">
                    Showing {transactions.length - hiddenRows} of {transactions.length} transactions
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setShown({ params, rows: shownRows + ROWS_PER_PAGE })}
                  >
                    Show {Math.min(hiddenRows, ROWS_PER_PAGE)} more
                  </Button>
                </div>
              )}
            </>
          )}
        </div>

        {panelMounted && panelTx && !overlay && (
          <div className="w-96 shrink-0 overflow-hidden">
            <div
              className={`h-full transition-transform duration-200 ease-out ${panelVisible ? 'translate-x-0' : 'translate-x-full'}`}
              onTransitionEnd={handlePanelTransitionEnd}
            >
              <TransactionDetailPanel
                transaction={panelTx}
                categoryMap={categoryMap}
                groups={groups as CategoryGroup[]}
                payees={payees}
                accounts={accounts}
                accountName={accountInfoMap.get(panelTx.accountId)?.name}
                accountType={accountInfoMap.get(panelTx.accountId)?.type}
                accountLogo={accountInfoMap.get(panelTx.accountId)?.logo}
                onClose={() => setDetailId(null)}
              />
            </div>
          </div>
        )}
      </div>

      {/* Phones: the entry form in a sheet (splits and transfers included) */}
      {accountId && isPhone && (
        <Modal isOpen={showAdd} onClose={() => setShowAdd(false)} title="New transaction">
          <TransactionFormRow
            layout="sheet"
            accountId={accountId}
            groups={groups as CategoryGroup[]}
            payees={payees}
            accounts={accounts}
            onSave={handleCreate}
            onCancel={() => setShowAdd(false)}
          />
        </Modal>
      )}

      {accountId && (
        <ImportModal
          isOpen={showImport}
          onClose={() => setShowImport(false)}
          accountId={accountId}
        />
      )}

      <EditCategoryModal
        isOpen={showEditCategoryModal}
        count={selection.size}
        groups={groups as CategoryGroup[]}
        onClose={() => setShowEditCategoryModal(false)}
        onConfirm={handleBatchEditCategory}
      />

      <DeleteTransactionsModal
        isOpen={showDeleteModal}
        count={selection.size}
        onClose={() => setShowDeleteModal(false)}
        onConfirm={handleBatchDelete}
      />

      {panelMounted &&
        panelTx &&
        overlay &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex justify-end cursor-pointer"
            onClick={() => setDetailId(null)}
          >
            <div
              className={`absolute inset-0 bg-black/20 transition-opacity duration-200 ${panelVisible ? 'opacity-100' : 'opacity-0'}`}
            />
            <div
              className={`relative h-full transition-transform duration-200 ease-out ${panelVisible ? 'translate-x-0' : 'translate-x-full'}`}
              onClick={(e) => e.stopPropagation()}
              onTransitionEnd={handlePanelTransitionEnd}
            >
              <TransactionDetailPanel
                transaction={panelTx}
                categoryMap={categoryMap}
                groups={groups as CategoryGroup[]}
                payees={payees}
                accounts={accounts}
                accountName={accountInfoMap.get(panelTx.accountId)?.name}
                accountType={accountInfoMap.get(panelTx.accountId)?.type}
                accountLogo={accountInfoMap.get(panelTx.accountId)?.logo}
                onClose={() => setDetailId(null)}
              />
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

/** Ticks every row shown, or none; shows a dash when only some are ticked */
function SelectAllCheckbox({
  state,
  count,
  disabled,
  onToggle,
}: {
  state: 'all' | 'some' | 'none';
  count: number;
  disabled: boolean;
  onToggle: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === 'some';
  }, [state]);
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={state === 'all'}
      disabled={disabled}
      onChange={onToggle}
      aria-label={
        state === 'all' ? 'Clear selection' : `Select all ${countTransactions(count)} shown`
      }
      title={state === 'all' ? 'Clear selection' : 'Select all shown'}
      className={CHECKBOX_CLASS}
    />
  );
}
