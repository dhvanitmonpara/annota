CREATE TABLE `images` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`id` text NOT NULL,
	`project_id` text NOT NULL,
	`import_id` text NOT NULL,
	`filename` text NOT NULL,
	`source_path` text NOT NULL,
	`hash` text NOT NULL,
	`format` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`bytes` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`import_id`) REFERENCES `dataset_imports`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `images_id_unique` ON `images` (`id`);--> statement-breakpoint
CREATE INDEX `images_project_sequence` ON `images` (`project_id`,`sequence`);--> statement-breakpoint
CREATE UNIQUE INDEX `images_project_hash` ON `images` (`project_id`,`hash`);--> statement-breakpoint
CREATE INDEX `images_import` ON `images` (`import_id`);--> statement-breakpoint
CREATE TABLE `dataset_imports` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`source` text NOT NULL,
	`created_at` integer NOT NULL,
	`report` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `imports_project` ON `dataset_imports` (`project_id`,`created_at`);