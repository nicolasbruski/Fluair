-- Additive foundation for versioned technical data, images and normalized tax
-- components. Legacy fixed tax columns remain untouched and are the fallback
-- for rows that have no normalized components.

ALTER TABLE `media_assets`
  ADD COLUMN `origin` VARCHAR(32) NOT NULL DEFAULT 'LEGACY_UNKNOWN';

ALTER TABLE `price_list_items`
  ADD COLUMN `technical_information` VARCHAR(2000) NULL,
  ADD COLUMN `commercially_available` BOOLEAN NULL,
  ADD COLUMN `version_image_id` CHAR(36) NULL,
  ADD INDEX `price_list_items_version_image_id_idx` (`version_image_id`),
  ADD CONSTRAINT `price_list_items_version_image_id_fkey`
    FOREIGN KEY (`version_image_id`) REFERENCES `media_assets` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `products`
  ADD COLUMN `technical_information` VARCHAR(2000) NULL,
  ADD COLUMN `technical_information_source_item_id` CHAR(36) NULL,
  ADD INDEX `products_technical_information_source_item_id_idx` (`technical_information_source_item_id`);

CREATE TABLE `price_list_item_tax_components` (
  `id` CHAR(36) NOT NULL,
  `price_list_item_id` CHAR(36) NOT NULL,
  `code` VARCHAR(32) NOT NULL,
  `calculation_mode` VARCHAR(40) NOT NULL,
  `rate` DECIMAL(15, 8) NULL,
  `source_unit_amount` DECIMAL(25, 8) NULL,
  `source_tax_base` DECIMAL(25, 8) NULL,
  `included_in_price` BOOLEAN NOT NULL,
  `source_label` VARCHAR(120) NULL,
  `source_column` SMALLINT UNSIGNED NULL,
  `display_order` SMALLINT UNSIGNED NOT NULL DEFAULT 0,

  UNIQUE INDEX `price_list_item_tax_components_price_list_item_id_code_key` (`price_list_item_id`, `code`),
  INDEX `price_list_item_tax_components_code_idx` (`code`),
  PRIMARY KEY (`id`),
  CONSTRAINT `price_list_item_tax_components_price_list_item_id_fkey`
    FOREIGN KEY (`price_list_item_id`) REFERENCES `price_list_items` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `order_item_tax_components` (
  `id` CHAR(36) NOT NULL,
  `order_item_id` CHAR(36) NOT NULL,
  `code` VARCHAR(32) NOT NULL,
  `calculation_mode` VARCHAR(40) NOT NULL,
  `selected` BOOLEAN NOT NULL,
  `rate` DECIMAL(15, 8) NULL,
  `source_unit_amount` DECIMAL(25, 8) NULL,
  `tax_base` DECIMAL(25, 8) NULL,
  `unit_amount` DECIMAL(25, 8) NOT NULL,
  `included_in_price` BOOLEAN NOT NULL,
  `display_order` SMALLINT UNSIGNED NOT NULL DEFAULT 0,

  UNIQUE INDEX `order_item_tax_components_order_item_id_code_key` (`order_item_id`, `code`),
  INDEX `order_item_tax_components_code_idx` (`code`),
  PRIMARY KEY (`id`),
  CONSTRAINT `order_item_tax_components_order_item_id_fkey`
    FOREIGN KEY (`order_item_id`) REFERENCES `order_items` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `order_price_approval_item_tax_components` (
  `id` CHAR(36) NOT NULL,
  `order_approval_item_id` CHAR(36) NOT NULL,
  `code` VARCHAR(32) NOT NULL,
  `calculation_mode` VARCHAR(40) NOT NULL,
  `selected` BOOLEAN NOT NULL,
  `rate` DECIMAL(15, 8) NULL,
  `source_unit_amount` DECIMAL(25, 8) NULL,
  `tax_base` DECIMAL(25, 8) NULL,
  `unit_amount` DECIMAL(25, 8) NOT NULL,
  `included_in_price` BOOLEAN NOT NULL,
  `display_order` SMALLINT UNSIGNED NOT NULL DEFAULT 0,

  UNIQUE INDEX `approval_item_tax_code_uq` (`order_approval_item_id`, `code`),
  INDEX `order_price_approval_item_tax_components_code_idx` (`code`),
  PRIMARY KEY (`id`),
  CONSTRAINT `approval_item_tax_parent_fk`
    FOREIGN KEY (`order_approval_item_id`) REFERENCES `order_price_approval_items` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
