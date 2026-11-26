<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Api\Acl\Role;

use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\Assignee\ApprovalAssigneeSource;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * @internal
 */
#[Package('framework')]
final class RoleAssigneeSource implements ApprovalAssigneeSource
{
    public const IDENTITY = 'acl:roles@1.0.0';

    public function __construct(private readonly Connection $connection)
    {
    }

    public function getConfigurationSchema(): string
    {
        return <<<'JSON'
            {
                "type": "object",
                "additionalProperties": false,
                "required": ["roleIds"],
                "properties": {
                    "roleIds": {
                        "type": "array",
                        "minItems": 1,
                        "uniqueItems": true,
                        "items": {"type": "string", "pattern": "^[0-9a-f]{32}$", "maxLength": 32}
                    }
                }
            }
            JSON;
    }

    public function resolve(\stdClass $options, NodeExecutionContext $context): array
    {
        /** @var non-empty-list<string> $roleIds */
        $roleIds = $options->roleIds;
        $members = $this->connection->fetchFirstColumn(
            <<<'SQL'
                SELECT DISTINCT membership.user_id
                FROM acl_user_role membership
                INNER JOIN acl_role ON acl_role.id = membership.acl_role_id
                INNER JOIN `user` ON `user`.id = membership.user_id
                WHERE membership.acl_role_id IN (:roles)
                  AND acl_role.deleted_at IS NULL
                  AND `user`.active = 1
                  AND NOT EXISTS (SELECT 1 FROM app WHERE app.acl_role_id = acl_role.id)
                ORDER BY membership.user_id
                LOCK IN SHARE MODE
                SQL,
            ['roles' => Uuid::fromHexToBytesList($roleIds)],
            ['roles' => ArrayParameterType::BINARY],
        );

        return array_map(Uuid::fromBytesToHex(...), $members);
    }
}
