<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form;

use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * @internal
 */
#[Package('framework')]
class FormReleaseStore
{
    private const RELEASE_PREFIX = 'urn:shopwell:form:design:';

    public function __construct(private readonly Connection $connection)
    {
    }

    public static function releaseId(string $id, int $revision): string
    {
        return self::RELEASE_PREFIX . $id . ':' . $revision;
    }

    public function findRelease(string $id): ?PublishedForm
    {
        if (!preg_match('/^' . self::RELEASE_PREFIX . '([0-9a-f]{32}):([1-9][0-9]*)$/D', $id, $match)) {
            return null;
        }
        $schema = $this->connection->fetchOne('SELECT schema_json FROM form_release WHERE draft_id = ? AND revision = ?', [Uuid::fromHexToBytes($match[1]), $match[2]]);

        return $schema === false ? null : new PublishedForm($schema);
    }
}
