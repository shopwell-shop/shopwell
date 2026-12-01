<?php declare(strict_types=1);

namespace Shopwell\Core\Migration\V6_7;

use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Migration\MigrationStep;

/**
 * @internal
 */
#[Package('framework')]
class Migration1795700000CreateApprovalFlowParticipantTable extends MigrationStep
{
    public function getCreationTimestamp(): int
    {
        return 1795700000;
    }

    public function update(Connection $connection): void
    {
        $connection->executeStatement(<<<'SQL'
            CREATE TABLE IF NOT EXISTS `approval_flow_participant` (
                `id` BINARY(16) NOT NULL,
                `execution_id` BINARY(16) NOT NULL,
                `view` VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
                `recipient_id` BINARY(16) NOT NULL,
                `created_at` DATETIME(3) NOT NULL,
                `updated_at` DATETIME(3) NULL,
                PRIMARY KEY (`id`),
                UNIQUE KEY `uniq.approval_flow_participant.execution_recipient` (`execution_id`, `recipient_id`, `view`),
                KEY `idx.approval_flow_participant.recipient` (`recipient_id`, `view`, `execution_id`),
                CONSTRAINT `fk.approval_flow_participant.execution` FOREIGN KEY (`execution_id`) REFERENCES `approval_flow_execution` (`id`) ON DELETE RESTRICT
            ) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE utf8mb4_unicode_ci;
        SQL);
    }
}
