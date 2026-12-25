CREATE TABLE `ens_vouchers` (
	`name` text NOT NULL,
	`wallet` text NOT NULL,
	`until` integer,
	`takes_over` integer NOT NULL,
	PRIMARY KEY(`name`, `wallet`)
);
--> statement-breakpoint
CREATE INDEX `ens_vouchers_wallet` ON `ens_vouchers` (`wallet`);