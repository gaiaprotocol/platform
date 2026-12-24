CREATE TABLE `ens_names` (
	`name` text PRIMARY KEY NOT NULL,
	`wallet` text NOT NULL,
	`voucher_until` integer,
	`takes_over` integer NOT NULL
);
