CREATE TABLE `pending_cleanup` (
	`id` text PRIMARY KEY NOT NULL,
	`image_ids` text NOT NULL,
	`export_ids` text NOT NULL
);
