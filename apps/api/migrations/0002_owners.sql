CREATE TABLE `jobs` (
	`name` text PRIMARY KEY NOT NULL,
	`block` integer,
	`finished_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `gods` ADD `owner` text;--> statement-breakpoint
ALTER TABLE `gods` ADD `changed_at` integer;--> statement-breakpoint
CREATE INDEX `gods_owner` ON `gods` (`owner`);