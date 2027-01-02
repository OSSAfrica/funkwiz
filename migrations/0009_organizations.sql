CREATE TABLE `ai_app_space` (
	`user_id` text NOT NULL,
	`client_id` text NOT NULL,
	`organization_id` text NOT NULL,
	PRIMARY KEY(`user_id`, `client_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`client_id`) REFERENCES `oauth_client`(`client_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `organization_profile` (
	`organization_id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`created_by` text,
	`approve_joins` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `organization_profile_creator_idx` ON `organization_profile` (`created_by`);--> statement-breakpoint
CREATE TABLE `workspace_domain` (
	`organization_id` text PRIMARY KEY NOT NULL,
	`domain` text NOT NULL,
	`proof` text NOT NULL,
	`verified_at` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `workspace_domain_verified_idx` ON `workspace_domain` (`domain`) WHERE "workspace_domain"."verified_at" IS NOT NULL;--> statement-breakpoint
CREATE TABLE `workspace_join_link` (
	`organization_id` text PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `workspace_join_link_token_hash_unique` ON `workspace_join_link` (`token_hash`);--> statement-breakpoint
CREATE TABLE `workspace_join_request` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`user_id` text NOT NULL,
	`via` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `workspace_join_request_user_idx` ON `workspace_join_request` (`organization_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `workspace_join_request_person_idx` ON `workspace_join_request` (`user_id`);--> statement-breakpoint
ALTER TABLE `hosted_tenant` ADD `last_organization_id` text REFERENCES organization(id) ON DELETE set null;