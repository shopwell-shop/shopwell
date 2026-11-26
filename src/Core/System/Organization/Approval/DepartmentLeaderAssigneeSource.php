<?php declare(strict_types=1);

namespace Shopwell\Core\System\Organization\Approval;

use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\Assignee\ApprovalAssigneeSource;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * @internal
 */
#[Package('fundamentals@framework')]
final class DepartmentLeaderAssigneeSource implements ApprovalAssigneeSource
{
    public const IDENTITY = 'organization:department-leaders@1.0.0';

    public function __construct(private readonly Connection $connection)
    {
    }

    public function getConfigurationSchema(): string
    {
        return '{"type":"object","maxProperties":0}';
    }

    public function resolve(\stdClass $options, NodeExecutionContext $context): array
    {
        if ($context->initiatorId === null) {
            return [];
        }

        $leaders = $this->connection->fetchFirstColumn(
            <<<'SQL'
                SELECT leader.user_id
                FROM user_organization_unit AS requester
                INNER JOIN organization_unit AS department ON department.id = requester.organization_unit_id
                INNER JOIN organization ON organization.id = department.organization_id
                INNER JOIN user_organization_unit AS leader ON leader.organization_unit_id = department.id
                INNER JOIN `user` ON `user`.id = leader.user_id
                WHERE requester.user_id = :initiator AND requester.is_primary = 1
                  AND department.active = 1 AND organization.active = 1
                  AND leader.is_leader = 1 AND `user`.active = 1
                ORDER BY leader.leader_position, leader.id
                LOCK IN SHARE MODE
                SQL,
            ['initiator' => Uuid::fromHexToBytes($context->initiatorId)],
        );

        return array_map(Uuid::fromBytesToHex(...), $leaders);
    }
}
