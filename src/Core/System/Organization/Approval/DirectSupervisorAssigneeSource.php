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
final class DirectSupervisorAssigneeSource implements ApprovalAssigneeSource
{
    public const IDENTITY = 'organization:direct-supervisor@1.0.0';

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

        $supervisorId = $this->connection->fetchOne(
            <<<'SQL'
                SELECT supervisor.user_id
                FROM user_organization_unit AS requester
                INNER JOIN user_organization_unit AS supervisor ON supervisor.id = requester.supervisor_membership_id
                INNER JOIN organization_unit AS department ON department.id = requester.organization_unit_id
                INNER JOIN organization_unit AS supervisor_department ON supervisor_department.id = supervisor.organization_unit_id
                INNER JOIN organization ON organization.id = department.organization_id
                INNER JOIN `user` ON `user`.id = supervisor.user_id
                WHERE requester.user_id = :initiator AND requester.is_primary = 1
                  AND department.active = 1 AND supervisor_department.active = 1
                  AND organization.active = 1 AND `user`.active = 1
                LOCK IN SHARE MODE
                SQL,
            ['initiator' => Uuid::fromHexToBytes($context->initiatorId)],
        );

        return $supervisorId === false ? [] : [Uuid::fromBytesToHex($supervisorId)];
    }
}
