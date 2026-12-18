import {
  sqliteTable,
  text,
  integer,
  uniqueIndex,
  index,
  customType,
} from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import { secretCipher } from './secretCrypto.js';

/** TEXT column encrypted at rest when a key is configured (see secretCrypto.ts). Can't be queried by value. */
const encryptedText = customType<{ data: string; driverData: string }>({
  dataType: () => 'text',
  toDriver: (value) => secretCipher.encrypt(value),
  fromDriver: (value) => secretCipher.decrypt(value),
});

export const accounts = sqliteTable('accounts', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  type: text('type').notNull(),
  startingBalance: integer('starting_balance').notNull().default(0),
  isOffBudget: integer('is_off_budget').notNull().default(0),
  sortOrder: integer('sort_order').notNull().default(0),
  closedAt: text('closed_at'),
  /** Custom logo as a small image data URL; null = colored initials */
  logo: text('logo'),
  /** How this account's bank writes its CSV files (JSON `ImportSettings`), from the last import */
  importSettings: text('import_settings'),
  /** ISO 4217 code of the account's currency; null = the budget's currency */
  currency: text('currency'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const categoryGroups = sqliteTable('category_groups', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  isIncome: integer('is_income').notNull().default(0),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const categories = sqliteTable('categories', {
  id: text('id').primaryKey(),
  groupId: text('group_id')
    .notNull()
    .references(() => categoryGroups.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  icon: text('icon'),
  budgetType: text('budget_type'),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const payees = sqliteTable('payees', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  defaultCategoryId: text('default_category_id').references(() => categories.id, {
    onDelete: 'set null',
  }),
  /** Custom logo as a small image data URL; null = colored initials */
  logo: text('logo'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const transactions = sqliteTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    amount: integer('amount').notNull(),
    payeeId: text('payee_id').references(() => payees.id, { onDelete: 'set null' }),
    payeeName: text('payee_name'),
    categoryId: text('category_id').references(() => categories.id, { onDelete: 'set null' }),
    notes: text('notes'),
    reconciled: integer('reconciled').notNull().default(0),
    transferTransactionId: text('transfer_transaction_id'),
    isParent: integer('is_parent').notNull().default(0),
    parentTransactionId: text('parent_transaction_id'),
    importedId: text('imported_id'),
    /** Raw payee text from the bank or CSV, kept so rules can match it after a rename */
    importedPayee: text('imported_payee'),
    /**
     * 1 for a balance correction (reconciliation, "Update value"): it changes the balance, but
     * while it has no category, income and spending reports leave it out
     */
    isAdjustment: integer('is_adjustment').notNull().default(0),
    scheduleId: text('schedule_id').references(() => schedules.id, { onDelete: 'set null' }),
    /**
     * In an account with another currency than the budget's: what the transaction is worth in
     * the budget's currency (budget and reports count this). Null = the same as `amount`.
     */
    mainAmount: integer('main_amount'),
    /** Where `mainAmount` came from: rate | manual | transfer | missing (services/mainAmounts.ts) */
    mainAmountSource: text('main_amount_source'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('transactions_account_date_idx').on(table.accountId, table.date),
    index('transactions_category_idx').on(table.categoryId),
    index('transactions_date_idx').on(table.date),
    index('transactions_imported_id_idx').on(table.importedId),
    index('idx_transactions_schedule').on(table.scheduleId),
  ],
);

export const budgetMonths = sqliteTable(
  'budget_months',
  {
    id: text('id').primaryKey(),
    month: text('month').notNull(),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
    budgeted: integer('budgeted').notNull().default(0),
    notes: text('notes'),
  },
  (table) => [uniqueIndex('budget_months_month_category_idx').on(table.month, table.categoryId)],
);

export const rules = sqliteTable('rules', {
  id: text('id').primaryKey(),
  conditions: text('conditions').notNull(),
  actions: text('actions').notNull(),
  /** 'and' = every condition must match, 'or' = any one */
  conditionsOp: text('conditions_op').notNull().default('and'),
  enabled: integer('enabled').notNull().default(1),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const schedules = sqliteTable(
  'schedules',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    amount: integer('amount').notNull(),
    amountType: text('amount_type').notNull().default('exact'),
    recurrenceType: text('recurrence_type').notNull(),
    recurrenceRule: text('recurrence_rule').notNull().default('{}'),
    startDate: text('start_date').notNull(),
    endDate: text('end_date'),
    weekendAdjust: text('weekend_adjust').notNull().default('none'),
    dateFlexibility: integer('date_flexibility').notNull().default(3),
    accountId: text('account_id').references(() => accounts.id, { onDelete: 'set null' }),
    transferAccountId: text('transfer_account_id').references(() => accounts.id, {
      onDelete: 'set null',
    }),
    categoryId: text('category_id').references(() => categories.id, { onDelete: 'set null' }),
    payeeId: text('payee_id').references(() => payees.id, { onDelete: 'set null' }),
    notes: text('notes'),
    status: text('status').notNull().default('active'),
    autoCreate: integer('auto_create').notNull().default(0),
    autoCreateFrom: text('auto_create_from'),
    source: text('source').notNull().default('manual'),
    occurrenceHorizon: text('occurrence_horizon'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('idx_schedules_status').on(table.status),
    index('idx_schedules_payee').on(table.payeeId),
    index('idx_schedules_account').on(table.accountId),
  ],
);

export const scheduleOccurrences = sqliteTable(
  'schedule_occurrences',
  {
    id: text('id').primaryKey(),
    scheduleId: text('schedule_id')
      .notNull()
      .references(() => schedules.id, { onDelete: 'cascade' }),
    scheduledDate: text('scheduled_date').notNull(),
    expectedDate: text('expected_date').notNull(),
    expectedAmount: integer('expected_amount').notNull(),
    status: text('status').notNull().default('pending'),
    matchedTransactionId: text('matched_transaction_id').references(() => transactions.id, {
      onDelete: 'set null',
    }),
    matchType: text('match_type'),
    matchConfidence: integer('match_confidence'),
    skippedAt: text('skipped_at'),
    paidAt: text('paid_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex('idx_occ_schedule_date_unique').on(table.scheduleId, table.scheduledDate),
    index('idx_occ_expected_date').on(table.expectedDate),
    index('idx_occ_status').on(table.status),
    uniqueIndex('idx_occ_matched_tx_unique').on(table.matchedTransactionId),
  ],
);

export const scheduleMatchDismissals = sqliteTable(
  'schedule_match_dismissals',
  {
    id: text('id').primaryKey(),
    occurrenceId: text('occurrence_id')
      .notNull()
      .references(() => scheduleOccurrences.id, { onDelete: 'cascade' }),
    transactionId: text('transaction_id')
      .notNull()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    dismissedAt: text('dismissed_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [uniqueIndex('idx_dismissal_unique').on(table.occurrenceId, table.transactionId)],
);

/**
 * Pairs of transactions the user said aren't a transfer, so they're never suggested again.
 * The id is the pair itself (`pairKey` in services/transferMatching.ts: smaller id first).
 */
export const transferMatchDismissals = sqliteTable('transfer_match_dismissals', {
  id: text('id').primaryKey(),
  transactionId: text('transaction_id')
    .notNull()
    .references(() => transactions.id, { onDelete: 'cascade' }),
  otherTransactionId: text('other_transaction_id')
    .notNull()
    .references(() => transactions.id, { onDelete: 'cascade' }),
  dismissedAt: text('dismissed_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const customReports = sqliteTable('custom_reports', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  config: text('config').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const dashboardPages = sqliteTable('dashboard_pages', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  // JSON date range the dashboard's widgets follow by default; null means the last 6 months
  dateRange: text('date_range'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

// A report widget on a dashboard page. `meta` is a JSON string whose shape depends on
// `type`; custom report widgets point at their report so deleting it removes the widget.
export const dashboardWidgets = sqliteTable('dashboard_widgets', {
  id: text('id').primaryKey(),
  pageId: text('page_id')
    .notNull()
    .references(() => dashboardPages.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  customReportId: text('custom_report_id').references(() => customReports.id, {
    onDelete: 'cascade',
  }),
  x: integer('x').notNull().default(0),
  y: integer('y').notNull().default(0),
  width: integer('width').notNull().default(6),
  height: integer('height').notNull().default(4),
  meta: text('meta').notNull().default('{}'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const goals = sqliteTable('goals', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  targetAmount: integer('target_amount').notNull(),
  currentAmount: integer('current_amount').notNull().default(0),
  targetDate: text('target_date'),
  accountId: text('account_id').references(() => accounts.id, { onDelete: 'set null' }),
  icon: text('icon').notNull().default('🎯'),
  color: text('color').notNull().default('#2563EB'),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const simplefinConnections = sqliteTable('simplefin_connections', {
  id: text('id').primaryKey(),
  accessUrl: encryptedText('access_url').notNull(),
  connectionName: text('connection_name').notNull(),
  syncStatus: text('sync_status').notNull().default('good'),
  syncError: text('sync_error'),
  lastSyncedAt: text('last_synced_at'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const simplefinAccountMappings = sqliteTable(
  'simplefin_account_mappings',
  {
    id: text('id').primaryKey(),
    connectionId: text('connection_id')
      .notNull()
      .references(() => simplefinConnections.id, { onDelete: 'cascade' }),
    simplefinAccountId: text('simplefin_account_id').notNull(),
    accountId: text('account_id').references(() => accounts.id, { onDelete: 'set null' }),
    simplefinAccountName: text('simplefin_account_name').notNull(),
    /** The bank account's currency (ISO 4217), for accounts created from it */
    currency: text('currency'),
    isEnabled: integer('is_enabled').notNull().default(1),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex('simplefin_account_mapping_unique').on(
      table.connectionId,
      table.simplefinAccountId,
    ),
  ],
);

export const plaidConfig = sqliteTable('plaid_config', {
  id: text('id').primaryKey(),
  clientId: text('client_id').notNull(),
  secret: encryptedText('secret').notNull(),
  environment: text('environment').notNull().default('development'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const plaidItems = sqliteTable('plaid_items', {
  id: text('id').primaryKey(),
  plaidItemId: text('plaid_item_id').notNull(),
  institutionId: text('institution_id').notNull(),
  institutionName: text('institution_name').notNull(),
  accessToken: encryptedText('access_token').notNull(),
  cursor: text('cursor'),
  lastSyncedAt: text('last_synced_at'),
  syncStatus: text('sync_status').notNull().default('good'),
  syncError: text('sync_error'),
  consentExpiresAt: text('consent_expires_at'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const plaidAccountMappings = sqliteTable(
  'plaid_account_mappings',
  {
    id: text('id').primaryKey(),
    plaidItemId: text('plaid_item_id')
      .notNull()
      .references(() => plaidItems.id, { onDelete: 'cascade' }),
    plaidAccountId: text('plaid_account_id').notNull(),
    accountId: text('account_id').references(() => accounts.id, { onDelete: 'set null' }),
    plaidAccountName: text('plaid_account_name').notNull(),
    plaidAccountType: text('plaid_account_type').notNull(),
    plaidAccountMask: text('plaid_account_mask'),
    /** The bank account's currency (ISO 4217), for accounts created from it */
    currency: text('currency'),
    isEnabled: integer('is_enabled').notNull().default(1),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex('plaid_account_mapping_unique').on(table.plaidItemId, table.plaidAccountId),
  ],
);

// --- Enable Banking (European banks, PSD2) ---

/** The user's own Enable Banking application (single row, id='default'). */
export const enableBankingConfig = sqliteTable('enable_banking_config', {
  id: text('id').primaryKey(),
  applicationId: text('application_id').notNull(),
  /** The application's RSA private key (PEM), used to sign API requests */
  privateKey: encryptedText('private_key').notNull(),
  /** Name and environment from Enable Banking, for display only */
  applicationName: text('application_name'),
  environment: text('environment'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

/** One bank login (an Enable Banking session), valid until the consent expires. */
export const enableBankingConnections = sqliteTable('enable_banking_connections', {
  id: text('id').primaryKey(),
  sessionId: encryptedText('session_id').notNull(),
  aspspName: text('aspsp_name').notNull(),
  aspspCountry: text('aspsp_country').notNull(),
  psuType: text('psu_type').notNull().default('personal'),
  /** When the bank's consent ends (ISO timestamp); the user reconnects after that */
  validUntil: text('valid_until'),
  syncStatus: text('sync_status').notNull().default('good'),
  syncError: text('sync_error'),
  lastSyncedAt: text('last_synced_at'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const enableBankingAccountMappings = sqliteTable(
  'enable_banking_account_mappings',
  {
    id: text('id').primaryKey(),
    connectionId: text('connection_id')
      .notNull()
      .references(() => enableBankingConnections.id, { onDelete: 'cascade' }),
    /** The bank account's id in the current session (changes when the user reconnects) */
    accountUid: text('account_uid').notNull(),
    /** Stays the same across sessions, so a reconnect finds the same account */
    identificationHash: text('identification_hash'),
    iban: text('iban'),
    name: text('name').notNull(),
    currency: text('currency'),
    cashAccountType: text('cash_account_type'),
    accountId: text('account_id').references(() => accounts.id, { onDelete: 'set null' }),
    isEnabled: integer('is_enabled').notNull().default(1),
    /** Latest booking date imported, so the next sync asks for a little before it */
    lastBookedDate: text('last_booked_date'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('enable_banking_account_mappings_connection_idx').on(table.connectionId)],
);

// --- Server mode (self-hosted / Docker) login ---

/** The single login password, as an scrypt hash. Only used in server mode. */
export const authConfig = sqliteTable('auth_config', {
  id: text('id').primaryKey(),
  passwordHash: text('password_hash').notNull(),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

/** Login sessions. `id` is the SHA-256 of the session token, never the token itself. */
export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  expiresAt: text('expires_at').notNull(),
  /** The browser that signed in (listed in Settings → Server → Signed-in devices) */
  userAgent: text('user_agent'),
  /** Roughly when the session was last used (updated at most every few minutes) */
  lastUsedAt: text('last_used_at'),
});

/** The budget's own settings: one row, id 'budget' */
export const budgetSettings = sqliteTable('budget_settings', {
  id: text('id').primaryKey(),
  /** ISO 4217 code of the budget's currency; null = not chosen yet (the device's symbol is shown) */
  currency: text('currency'),
  /** 1 = download ECB reference rates (opt in: it's a request to another server) */
  ratesEnabled: integer('rates_enabled').notNull().default(0),
  /** Where to download them from; null = Frankfurter's public server */
  ratesUrl: text('rates_url'),
  ratesLastFetchedAt: text('rates_last_fetched_at'),
  ratesLastError: text('rates_last_error'),
  /** 1 = download EOD ticker prices (opt in: it's a request to another server) */
  pricesEnabled: integer('prices_enabled').notNull().default(0),
  /** Where to download EOD ticker prices from; null = default Yahoo Finance chart endpoint */
  pricesUrl: text('prices_url'),
  pricesLastFetchedAt: text('prices_last_fetched_at'),
  pricesLastError: text('prices_last_error'),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

/**
 * Exchange rates: on `date`, one `base` was `rate` `quote` (a decimal string, never a float).
 * Ids are `source:date:base:quote`, so two devices downloading the same day write the same row.
 */
export const exchangeRates = sqliteTable(
  'exchange_rates',
  {
    id: text('id').primaryKey(),
    date: text('date').notNull(),
    base: text('base').notNull(),
    quote: text('quote').notNull(),
    rate: text('rate').notNull(),
    /** ecb | manual */
    source: text('source').notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('exchange_rates_pair_date_idx').on(table.base, table.quote, table.date)],
);

/**
 * Security trades (buy/sell) linked 1-to-1 to a cash `transactions` row.
 * `transactions.amount` holds the cash impact; `trades` holds the position details.
 */
export const trades = sqliteTable(
  'trades',
  {
    id: text('id').primaryKey(),
    transactionId: text('transaction_id')
      .notNull()
      .unique()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    /** 'buy' | 'sell' */
    tradeType: text('trade_type').notNull(),
    /** Uppercase ticker symbol (e.g. 'AAPL', 'VTI', 'BTC-USD') */
    symbol: text('symbol').notNull(),
    /** Security classification: 'Stock' | 'ETF' | 'Mutual Fund' | 'Crypto' | null */
    assetType: text('asset_type'),
    /** Exact decimal string of shares/units traded (e.g. '10', '2.5', '0.00125') */
    quantity: text('quantity').notNull(),
    /** Price per share/unit in the account's currency minor units */
    price: integer('price').notNull(),
    /** Optional commission/fee in the account's currency minor units (always >= 0) */
    fee: integer('fee').notNull().default(0),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('trades_symbol_idx').on(table.symbol)],
);

/**
 * End-of-day ticker prices: on `date`, 1 unit of `symbol` was `price` in `currency` (minor units).
 * Ids are `source:date:symbol`, mirroring `exchange_rates`.
 */
export const tickerPrices = sqliteTable(
  'ticker_prices',
  {
    id: text('id').primaryKey(),
    symbol: text('symbol').notNull(),
    date: text('date').notNull(),
    price: integer('price').notNull(),
    currency: text('currency').notNull(),
    /** api | manual | trade */
    source: text('source').notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('ticker_prices_symbol_date_idx').on(table.symbol, table.date)],
);
