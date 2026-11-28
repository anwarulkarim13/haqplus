-- Brings production D1 up to the Drizzle schema without rebuilding any table that holds data.
-- Additive only, apart from rebuilding the empty `reviews` table.

-- admin_users: an empty permission list denies access; the Owner gets full access explicitly.
ALTER TABLE `admin_users` ADD COLUMN `permissions` text DEFAULT '[]';--> statement-breakpoint
UPDATE `admin_users` SET `permissions` = '["*"]' WHERE `role` = 'Owner';--> statement-breakpoint

-- brands
ALTER TABLE `brands` ADD COLUMN `is_featured` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `brands` ADD COLUMN `sort_order` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `brands` ADD COLUMN `is_trash` integer DEFAULT false NOT NULL;--> statement-breakpoint

-- coupons (0 rows on production)
ALTER TABLE `coupons` ADD COLUMN `name` text DEFAULT 'Special Discount' NOT NULL;--> statement-breakpoint
ALTER TABLE `coupons` ADD COLUMN `banner_image` text;--> statement-breakpoint
ALTER TABLE `coupons` ADD COLUMN `description` text;--> statement-breakpoint
ALTER TABLE `coupons` ADD COLUMN `start_date` text;--> statement-breakpoint
ALTER TABLE `coupons` ADD COLUMN `end_date` text;--> statement-breakpoint
ALTER TABLE `coupons` ADD COLUMN `status` text DEFAULT 'publish' NOT NULL;--> statement-breakpoint
DROP INDEX IF EXISTS `coupons_active_idx`;--> statement-breakpoint
ALTER TABLE `coupons` DROP COLUMN `expires_at`;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `coupons_active_idx` ON `coupons` (`is_active`,`end_date`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `coupons_status_idx` ON `coupons` (`status`);--> statement-breakpoint

-- reviews (0 rows on production, nothing references it, so a rebuild is safe)
DROP TABLE IF EXISTS `reviews`;--> statement-breakpoint
CREATE TABLE `reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`author` text NOT NULL,
	`role` text NOT NULL,
	`rating` integer DEFAULT 5 NOT NULL,
	`title` text NOT NULL,
	`content` text NOT NULL,
	`verified` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reviews_product_idx` ON `reviews` (`product_id`);--> statement-breakpoint

-- user_carts
CREATE TABLE IF NOT EXISTS `user_carts` (
	`user_id` text PRIMARY KEY NOT NULL,
	`items` text DEFAULT '[]' NOT NULL,
	`coupon_code` text,
	`discount_percent` integer DEFAULT 0,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint

-- Missing indexes. The order number index is unique: production has no duplicates today.
CREATE INDEX IF NOT EXISTS `orders_customer_id_idx` ON `orders` (`customer_id`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `orders_number_uidx` ON `orders` (`order_number`);--> statement-breakpoint
DROP INDEX IF EXISTS `orders_number_idx`;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `products_sub_cat_idx` ON `products` (`sub_category_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `products_child_cat_idx` ON `products` (`child_category_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `landing_product_idx` ON `landing_pages` (`product_id`);
