# Investment Trading — Feature & PR Strategy

## Overview

Split the investment trading feature into 5 sequential, squash-merged PRs:

1. Lock each PR into this fork (`origin/main`) via Squash & Merge.
2. Port each PR to the upstream repo sequentially by branching from `upstream/main` and cherry-picking the squashed commit (plus any fork follow-up fixes mapped to that PR).
3. Keep `Features/` in this fork only—do not include it in upstream PRs.

## PR Dependency Chain

```
PR 1 (DB Schema & Guards)
  └── PR 2 (Backend API & EOD Prices)
        ├── PR 3 (Trade & Holdings UX)
        │     └── PR 5 (Mixed CSV Import)
        └── PR 4 (Price Settings UX)
```

- **PR 1** must land before PR 2.
- **PR 2** must land before PR 3 and PR 4.
- **PR 3** must land before PR 5 (and PR 4 can land independently after PR 2, though it is currently stacked on PR 3).

## Tracking Table

| #   | Branch                            | Doc                                                      | Fork Status | Fork Squash SHA | Upstream Status | Upstream PR |
| --- | --------------------------------- | -------------------------------------------------------- | ----------- | --------------- | --------------- | ----------- |
| 1   | `feat/invest-1-db-schema`         | [pr-1-db-schema.md](./pr-1-db-schema.md)                 | Pending     | —               | Not opened      | —           |
| 2   | `feat/invest-2-backend-api`       | [pr-2-backend-api.md](./pr-2-backend-api.md)             | Pending     | —               | Not opened      | —           |
| 3   | `feat/invest-3-trade-holdings-ux` | [pr-3-trade-holdings-ux.md](./pr-3-trade-holdings-ux.md) | Pending     | —               | Not opened      | —           |
| 4   | `feat/invest-4-price-settings-ux` | [pr-4-price-settings-ux.md](./pr-4-price-settings-ux.md) | Pending     | —               | Not opened      | —           |
| 5   | `feat/invest-5-mixed-csv-import`  | [pr-5-mixed-csv-import.md](./pr-5-mixed-csv-import.md)   | Pending     | —               | Not opened      | —           |

## Sync Workflow

1. **Merge into fork (`origin/main`):**
   - Squash & Merge PR #N into `origin/main`.
   - Record the resulting squash commit SHA in the table above and in `pr-N-*.md`.
   - If you later fix a bug on `origin/main` that belongs to PR #N, log that commit SHA under **Follow-up / Fix Commits** in `pr-N-*.md`.
2. **Port to upstream:**
   - `git fetch upstream`
   - Create a branch from `upstream/main` (e.g. `git checkout -b upstream/invest-N upstream/main`).
   - `git cherry-pick <Fork Squash SHA>` (plus any follow-up commits listed in `pr-N-*.md`).
   - Open the upstream PR against `upstream/main`.
   - Wait for PR #N to merge upstream before opening PR #(N+1) so each PR sits cleanly on the actual merged `upstream/main`.
