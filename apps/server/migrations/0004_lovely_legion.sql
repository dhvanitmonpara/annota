CREATE TABLE `export_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`format` text NOT NULL,
	`status` text NOT NULL,
	`summary` text,
	`error` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `exports_project` ON `export_jobs` (`project_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `images` ADD `split` text;