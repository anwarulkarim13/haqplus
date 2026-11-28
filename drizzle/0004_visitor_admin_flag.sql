-- Ensure visitor_sessions and visitor_pageviews exist with is_admin column
-- Flags visits from admin/owner users for filtering in analytics dashboard

CREATE TABLE IF NOT EXISTS `visitor_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`ip_address` text,
	`city` text,
	`country` text DEFAULT 'BD',
	`device_type` text DEFAULT 'mobile',
	`os` text,
	`browser` text,
	`referrer` text,
	`traffic_source` text DEFAULT 'Direct',
	`utm_source` text,
	`utm_medium` text,
	`utm_campaign` text,
	`first_page` text,
	`last_page` text,
	`pageviews_count` integer DEFAULT 1 NOT NULL,
	`has_ordered` integer DEFAULT 0 NOT NULL,
	`is_admin` integer DEFAULT 0 NOT NULL,
	`last_active_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `visitor_pageviews` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`path` text NOT NULL,
	`page_title` text,
	`traffic_source` text DEFAULT 'Direct',
	`device_type` text DEFAULT 'mobile',
	`city` text,
	`is_admin` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
