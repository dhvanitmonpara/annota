CREATE TABLE `annotation_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`image_id` text NOT NULL,
	`stack` text NOT NULL,
	`snapshot` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`image_id`) REFERENCES `images`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `history_image_stack` ON `annotation_history` (`image_id`,`stack`,`id`);--> statement-breakpoint
ALTER TABLE `images` ADD `review` text DEFAULT 'unreviewed' NOT NULL;--> statement-breakpoint
ALTER TABLE `images` ADD `last_edit` text;--> statement-breakpoint
CREATE INDEX `images_project_review` ON `images` (`project_id`,`review`,`sequence`);