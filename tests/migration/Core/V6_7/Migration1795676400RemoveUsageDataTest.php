<?php declare(strict_types=1);

namespace Shopwell\Tests\Migration\Core\V6_7;

use Doctrine\DBAL\Connection;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Test\TestCaseBase\KernelLifecycleManager;
use Shopwell\Core\Framework\Uuid\Uuid;
use Shopwell\Core\Migration\V6_7\Migration1795676400RemoveUsageData;

/**
 * @internal
 */
#[Package('data-services')]
#[CoversClass(Migration1795676400RemoveUsageData::class)]
class Migration1795676400RemoveUsageDataTest extends TestCase
{
    public function testRemovesUsageDataWithoutRemovingOtherConsents(): void
    {
        $connection = KernelLifecycleManager::getConnection();
        $identifier = Uuid::randomHex();
        $key = 'usageData-entitySync-lastRun-' . $identifier;
        $connection->beginTransaction();

        try {
            $this->addConsent($connection, 'backend_data', $identifier);
            $this->addConsent($connection, 'product_analytics', $identifier);
            $this->addConsent($connection, 'usage_removal_test_extension', $identifier);

            $connection->insert('app_config', [
                '`key`' => $key,
                '`value`' => '2026-01-01',
            ]);

            $migration = new Migration1795676400RemoveUsageData();
            $migration->update($connection);
            $migration->update($connection);
            static::assertFalse($connection->fetchOne('SELECT `value` FROM `app_config` WHERE `key` = ?', [$key]));
            static::assertSame(['usage_removal_test_extension'], $connection->fetchFirstColumn(
                'SELECT `name` FROM `consent_state` WHERE `identifier` = ?',
                [$identifier],
            ));
        } finally {
            $connection->rollBack();
        }
    }

    public function testDropsTheUsageDataTable(): void
    {
        $connection = KernelLifecycleManager::getConnection();
        $connection->executeStatement('CREATE TABLE IF NOT EXISTS `usage_data_entity_deletion` (`id` BINARY(16) PRIMARY KEY)');

        try {
            $migration = new Migration1795676400RemoveUsageData();
            $migration->updateDestructive($connection);
            $migration->updateDestructive($connection);

            static::assertFalse($connection->createSchemaManager()->tablesExist(['usage_data_entity_deletion']));
        } finally {
            $connection->executeStatement('DROP TABLE IF EXISTS `usage_data_entity_deletion`');
        }
    }

    private function addConsent(Connection $connection, string $name, string $identifier): void
    {
        $connection->insert('consent_state', [
            'id' => Uuid::randomBytes(),
            'name' => $name,
            'identifier' => $identifier,
            'state' => 'accepted',
            'actor' => 'usage-removal-test',
            'updated_at' => '2026-01-01 00:00:00.000',
        ]);
    }
}
