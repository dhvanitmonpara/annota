CREATE TABLE `annotations` (
	`id` text PRIMARY KEY NOT NULL,
	`image_id` text NOT NULL,
	`class_id` text NOT NULL,
	`geometry` text NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`image_id`) REFERENCES `images`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `annotations_image_position` ON `annotations` (`image_id`,`position`);--> statement-breakpoint
CREATE INDEX `annotations_class` ON `annotations` (`class_id`);--> statement-breakpoint
CREATE TABLE `classes` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `classes_project_position` ON `classes` (`project_id`,`position`);--> statement-breakpoint
CREATE UNIQUE INDEX `classes_project_name` ON `classes` (`project_id`,`name`);--> statement-breakpoint
ALTER TABLE `images` ADD `revision` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `projects` ADD `class_revision` integer DEFAULT 0 NOT NULL;