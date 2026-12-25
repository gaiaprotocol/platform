CREATE TABLE `ens_vouchers` (
	`name` text NOT NULL,
	`wallet` text NOT NULL,
	`until` integer NOT NULL,
	`takes_over` integer NOT NULL,
	`check_at` integer,
	PRIMARY KEY(`name`, `wallet`)
);
--> statement-breakpoint
CREATE INDEX `ens_vouchers_wallet` ON `ens_vouchers` (`wallet`);