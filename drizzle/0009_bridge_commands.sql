CREATE TABLE IF NOT EXISTS `bridge_commands` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text,
	`type` text NOT NULL,
	`phone` text NOT NULL,
	`message` text,
	`sim_slot` integer DEFAULT 0 NOT NULL,
	`voice_preset` text,
	`status` text DEFAULT 'PENDING' NOT NULL,
	`audio_route` text,
	`recording_url` text,
	`duration_sec` real,
	`error_message` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `bridge_commands_status_created_idx` ON `bridge_commands` (`status`, `created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `bridge_commands_order_idx` ON `bridge_commands` (`order_id`);
