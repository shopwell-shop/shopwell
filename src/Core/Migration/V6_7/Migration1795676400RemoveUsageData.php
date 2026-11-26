<?php declare(strict_types=1);

namespace Shopwell\Core\Migration\V6_7;

use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Migration\MigrationStep;

/**
 * @internal
 */
#[Package('data-services')]
class Migration1795676400RemoveUsageData extends MigrationStep
{
    public function getCreationTimestamp(): int
    {
        return 1795676400;
    }

    public function update(Connection $connection): void
    {
        $consents = ['backend_data', 'product_analytics'];

        $connection->delete('scheduled_task', ['name' => 'usage_data.entity_data.collect']);
        $connection->executeStatement(
            'DELETE FROM `system_config` WHERE `configuration_key` IN (:keys)',
            ['keys' => ['core.usageData.consentState', 'core.usageData.lastEntitySyncRunDate']],
            ['keys' => ArrayParameterType::STRING],
        );
        $connection->executeStatement(
            'DELETE FROM `app_config` WHERE `key` LIKE :prefix',
            ['prefix' => 'usageData-entitySync-lastRun-%'],
        );
        $connection->delete('user_config', ['`key`' => 'settings.hideRenameBanner']);
        $connection->executeStatement(
            'DELETE FROM `consent_state` WHERE `name` IN (:consents)',
            ['consents' => $consents],
            ['consents' => ArrayParameterType::STRING],
        );
        $connection->executeStatement(
            'DELETE FROM `consent_log` WHERE `consent_name` IN (:consents)',
            ['consents' => $consents],
            ['consents' => ArrayParameterType::STRING],
        );
    }

    public function updateDestructive(Connection $connection): void
    {
        $connection->executeStatement('DROP TABLE IF EXISTS `usage_data_entity_deletion`');
    }
}
