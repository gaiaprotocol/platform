CREATE TABLE `look_counts` (
	`period` text NOT NULL,
	`scope` text NOT NULL,
	`count` integer NOT NULL,
	PRIMARY KEY(`period`, `scope`)
);
