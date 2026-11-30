<?php declare(strict_types=1);

namespace Shopwell\Core\Migration\V6_7;

use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Migration\MigrationStep;

/**
 * @internal
 */
#[Package('framework')]
class Migration1795752000CreateFormDesignTables extends MigrationStep
{
    public function getCreationTimestamp(): int
    {
        return 1795752000;
    }

    public function update(Connection $connection): void
    {
        $connection->executeStatement(<<<'SQL'
            CREATE TABLE IF NOT EXISTS `form_draft` (
                `id` BINARY(16) NOT NULL,
                `name` VARCHAR(255) NOT NULL,
                `revision` INT UNSIGNED NOT NULL,
                `published_id` VARCHAR(255) NULL,
                `design` JSON NOT NULL,
                `created_at` DATETIME(3) NOT NULL,
                `updated_at` DATETIME(3) NULL,
                PRIMARY KEY (`id`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
        SQL);

        $connection->executeStatement(<<<'SQL'
            CREATE TABLE IF NOT EXISTS `form_release` (
                `draft_id` BINARY(16) NOT NULL,
                `revision` INT UNSIGNED NOT NULL,
                `schema_json` LONGTEXT NOT NULL,
                `created_at` DATETIME(3) NOT NULL,
                PRIMARY KEY (`draft_id`, `revision`),
                CONSTRAINT `fk.form_release.draft` FOREIGN KEY (`draft_id`) REFERENCES `form_draft` (`id`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
        SQL);

        $connection->executeStatement(<<<'SQL'
            CREATE TABLE IF NOT EXISTS `form_submission_draft` (
                `id` BINARY(16) NOT NULL,
                `owner_id` BINARY(16) NOT NULL,
                `form_key` VARCHAR(255) NOT NULL,
                `version_id` BINARY(16) NOT NULL,
                `title` VARCHAR(255) NOT NULL,
                `answers` LONGTEXT NOT NULL,
                `revision` INT UNSIGNED NOT NULL,
                `updated_at` DATETIME(3) NOT NULL,
                PRIMARY KEY (`id`),
                KEY `idx.form_submission_draft.owner_updated` (`owner_id`, `updated_at`),
                CONSTRAINT `fk.form_submission_draft.owner` FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
        SQL);
    }
}
