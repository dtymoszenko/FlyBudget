# PR 1: Database Schema, Backup v4 & Budget/Balance Guards

- **Branch:** `feat/invest-1-db-schema`
- **Base:** `main`
- **Depends on:** None
- **Fork Status:** Pending (`origin/main` squash SHA: `—`)
- **Upstream Status:** Not opened (`upstream` PR: `—`)

## Summary

Adds the `trades` and `ticker_prices` database tables (migration `0025`), bumps backup schema version to 4, updates `mainAmountService` and `balances` for investment accounts/trades, and excludes trade-linked transactions/splits from budget queries.

## Source Commits (Pre-Squash)

- `3fc36cd` — `feat(db): add trades and ticker_prices schema and migration`
- `4e0c7c7` — `chore(db): add Drizzle snapshot for migration 0025`
- `39d19ad` — `chore(backup): bump backup version to 4 for new investment tables`
- `78f6ce7` — `fix(balances): exclude split children of trade-linked parents in isIncomeOrSpending`
- `3c32126` — `fix(server): exclude trades from budget queries and guard trade-linked splits`

## Files Changed

- `server/src/db/migrations/0025_investment_trading.sql`
- `server/src/db/migrations/meta/0025_snapshot.json`
- `server/src/db/migrations/meta/_journal.json`
- `server/src/db/schema.ts`
- `server/src/services/backupService.ts`
- `server/src/routes/backup.test.ts`
- `server/src/services/balances.ts`
- `server/src/services/mainAmountService.ts`
- `server/src/routes/budget.ts`
- `server/src/routes/transactions.ts`
- `server/src/services/transactionHelpers.ts`

## Follow-up / Fix Commits (to include when porting upstream)

- _None yet_
