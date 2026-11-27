<?php declare(strict_types=1);

namespace Shopwell\Core\Migration\V6_7;

use Doctrine\DBAL\Connection;
use Shopwell\Core\Defaults;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Migration\MigrationStep;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * @internal
 */
#[Package('framework')]
class Migration1794913187SetDefaultSystemConfigIgnoreMainVariantOnPriceSorting extends MigrationStep
{
    private const CONFIG_KEY = 'core.listing.ignoreMainVariantOnPriceSorting';

    public function getCreationTimestamp(): int
    {
        return 1794913187;
    }

    public function update(Connection $connection): void
    {
        if ($this->hasConfigValue($connection)) {
            return;
        }

        $connection->insert('system_config', [
            'id' => Uuid::randomBytes(),
            'configuration_key' => self::CONFIG_KEY,
            'configuration_value' => '{"_value": false}',
            'created_at' => (new \DateTime())->format(Defaults::STORAGE_DATE_TIME_FORMAT),
        ]);
    }

    private function hasConfigValue(Connection $connection): bool
    {
        return (bool) $connection->fetchOne('SELECT 1 FROM `system_config` WHERE `configuration_key` = :key', [
            'key' => self::CONFIG_KEY,
        ]);
    }
}
