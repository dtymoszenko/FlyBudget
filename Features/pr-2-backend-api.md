# PR 2: Backend Holdings, Trade API & EOD Ticker Price Service

- **Branch:** `feat/invest-2-backend-api`
- **Base:** `feat/invest-1-db-schema`
- **Depends on:** PR 1 (`feat/invest-1-db-schema`)
- **Fork Status:** Pending (`origin/main` squash SHA: `—`)
- **Upstream Status:** Not opened (`upstream` PR: `—`)

## Summary

Adds backend holdings valuation (`holdingsService`), trade CRUD and investment endpoints (`routes/investments.ts`), EOD ticker price fetching (`tickerPriceFetchService`), exact decimal helpers (`utils/decimal.ts`), and integrates investment accounts/trades into `accounts`, `transactions`, `reports`, `index.ts`, and `browser/app.ts` (demo).

## Source Commits (Pre-Squash)

- `0a054af` — `feat(server): add holdings valuation, trade API, and EOD ticker price service`

## Files Changed

- `server/src/browser/app.ts`
- `server/src/index.ts`
- `server/src/routes/accounts.ts`
- `server/src/routes/investments.ts`
- `server/src/routes/investments.test.ts`
- `server/src/routes/reports.ts`
- `server/src/routes/transactions.ts`
- `server/src/services/holdingsService.ts`
- `server/src/services/tickerPriceFetchService.ts`
- `server/src/services/tickerPriceFetchService.test.ts`
- `server/src/utils/decimal.ts`
- `server/src/utils/decimal.test.ts`
- `server/src/utils/importSettings.ts`

## Follow-up / Fix Commits (to include when porting upstream)

- _None yet_
