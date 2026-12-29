# PR 3: Trade Modal, Holdings Panel & Register Trade Display

- **Branch:** `feat/invest-3-trade-holdings-ux`
- **Base:** `feat/invest-2-backend-api`
- **Depends on:** PR 2 (`feat/invest-2-backend-api`)
- **Fork Status:** Pending (`origin/main` squash SHA: `—`)
- **Upstream Status:** Not opened (`upstream` PR: `—`)

## Summary

Adds client API/hooks/types for investments (`api/investments.ts`, `hooks/useInvestments.ts`), the `TradeModal` and `HoldingsPanel` components, and updates `AccountTransactions` and `TransactionRow` to display and manage trades.

## Source Commits (Pre-Squash)

- `117cb23` — `feat(client): add Trade modal, Holdings panel, and register trade display`

## Files Changed

- `client/src/api/investments.ts`
- `client/src/api/transactions.ts`
- `client/src/components/accounts/HoldingsPanel.tsx`
- `client/src/components/transactions/TradeModal.tsx`
- `client/src/components/transactions/TransactionRow.tsx`
- `client/src/hooks/useInvestments.ts`
- `client/src/hooks/useTransactions.ts`
- `client/src/pages/AccountTransactions.tsx`
- `client/src/types/index.ts`

## Follow-up / Fix Commits (to include when porting upstream)

- _None yet_
