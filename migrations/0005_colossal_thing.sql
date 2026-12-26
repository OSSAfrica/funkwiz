CREATE TABLE `quiz_ai_usage` (
	`scope_type` text NOT NULL,
	`scope_id` text NOT NULL,
	`day_key` text NOT NULL,
	`generation_count` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`scope_type`, `scope_id`)
);
