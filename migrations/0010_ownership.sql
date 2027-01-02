CREATE TABLE `workspace_closing` (
	`organization_id` text PRIMARY KEY NOT NULL,
	`requested_by` text,
	`closes_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`requested_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
ALTER TABLE `workspace_audit` ADD `subject_user_id` text REFERENCES user(id) ON DELETE set null;--> statement-breakpoint
UPDATE `workspace_audit` SET `subject_user_id` = COALESCE(
	(SELECT `user_id` FROM `member` WHERE `member`.`id` = `workspace_audit`.`subject_id`),
	(SELECT `id` FROM `user` WHERE `user`.`id` = `workspace_audit`.`subject_id`)
) WHERE `subject_id` IS NOT NULL;
