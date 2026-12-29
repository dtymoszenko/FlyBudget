# PR 5: Mixed CSV Import for Trades, Dividends & Interest

- **Branch:** `feat/invest-5-mixed-csv-import`
- **Base:** `feat/invest-4-price-settings-ux`
- **Depends on:** PR 3 (`feat/invest-3-trade-holdings-ux`)
- **Fork Status:** Pending (`origin/main` squash SHA: `—`)
- **Upstream Status:** Not opened (`upstream` PR: `—`)

## Summary

Extends CSV parsing (`utils/csv.ts`) and `ImportModal.tsx` to support mixed investment CSV imports (trades, dividends, and interest) with unit tests in `utils/csv.test.ts`.

## Source Commits (Pre-Squash)

- `4011ace` — `feat(client): support mixed CSV import for trades, dividends, and interest`

## Files Changed

- `client/src/components/transactions/ImportModal.tsx`
- `client/src/utils/csv.ts`
- `client/src/utils/csv.test.ts`

## Follow-up / Fix Commits (to include when porting upstream)

- _None yet_
