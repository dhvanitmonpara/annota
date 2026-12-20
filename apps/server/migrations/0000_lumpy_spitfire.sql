CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "project_name_length" CHECK(length(trim("projects"."name")) between 1 and 80)
);
--> statement-breakpoint
CREATE INDEX `projects_created` ON `projects` (`created_at`);