-- Investment account trading: linked 1-to-1 `trades` table for buy/sell positions,
-- `ticker_prices` for end-of-day market prices, and EOD price download settings on `budget_settings`.
CREATE TABLE `trades` (
	`id` text PRIMARY KEY NOT NULL,
	`transaction_id` text NOT NULL,
	`trade_type` text NOT NULL,
	`symbol` text NOT NULL,
	`asset_type` text,
	`quantity` text NOT NULL,
	`price` integer NOT NULL,
	`fee` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `trades_transaction_id_unique` ON `trades` (`transaction_id`);
--> statement-breakpoint
CREATE INDEX `trades_symbol_idx` ON `trades` (`symbol`);
--> statement-breakpoint
ALTER TABLE `budget_settings` ADD `prices_enabled` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `budget_settings` ADD `prices_url` text;
--> statement-breakpoint
ALTER TABLE `budget_settings` ADD `prices_last_fetched_at` text;
--> statement-breakpoint
ALTER TABLE `budget_settings` ADD `prices_last_error` text;
--> statement-breakpoint
CREATE TABLE `ticker_prices` (
	`id` text PRIMARY KEY NOT NULL,
	`symbol` text NOT NULL,
	`date` text NOT NULL,
	`price` integer NOT NULL,
	`currency` text NOT NULL,
	`source` text NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ticker_prices_symbol_date_idx` ON `ticker_prices` (`symbol`,`date`);
