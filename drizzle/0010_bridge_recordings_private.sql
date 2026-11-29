-- Call recordings are now kept under a private R2 key and played only through an admin route.
ALTER TABLE `bridge_commands` ADD `recording_key` text;
--> statement-breakpoint
ALTER TABLE `bridge_commands` ADD `created_by` text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `bridge_commands_type_status_idx` ON `bridge_commands` (`type`, `status`, `updated_at`);
