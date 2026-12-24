CREATE TABLE `given_up_names` (
	`name` text PRIMARY KEY NOT NULL,
	`address` text NOT NULL,
	`free_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `names` (
	`name` text PRIMARY KEY NOT NULL,
	`address` text NOT NULL,
	`created_at` integer NOT NULL,
	`taken_over_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `names_address_unique` ON `names` (`address`);