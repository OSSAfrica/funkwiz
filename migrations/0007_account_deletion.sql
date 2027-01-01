PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_workspace_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`actor_id` text,
	`action` text NOT NULL,
	`subject_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_workspace_audit`("id", "workspace_id", "actor_id", "action", "subject_id", "created_at") SELECT "id", "workspace_id", "actor_id", "action", "subject_id", "created_at" FROM `workspace_audit`;--> statement-breakpoint
DROP TABLE `workspace_audit`;--> statement-breakpoint
ALTER TABLE `__new_workspace_audit` RENAME TO `workspace_audit`;--> statement-breakpoint
PRAGMA foreign_keys=ON;