<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution;

use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Branch\ApprovalExecutionBranchStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Scope\ApprovalExecutionScopeStore;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Scope\ApprovalScopeSnapshot;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalParallelExecutionTest
 */
#[Package('framework')]
class ApprovalNodeContextLoader
{
    public function __construct(
        private readonly Connection $connection,
        private readonly ApprovalExecutionScopeStore $scopeStore,
    ) {
    }

    public function load(string $instanceId, ApprovalExecutionState $execution): NodeExecutionContext
    {
        $request = $this->connection->fetchAssociative(
            'SELECT r.form_json, r.initiator_id, b.form_schema
             FROM approval_flow_request r
             INNER JOIN approval_flow_binding b ON b.id = r.binding_id
             WHERE r.instance_id = :instance',
            ['instance' => Uuid::fromHexToBytes($instanceId)],
        );
        $formJson = $request === false ? '{}' : $request['form_json'];
        $formSchemaJson = $request['form_schema'] ?? null;
        $initiatorId = $request === false ? null : Uuid::fromBytesToHex($request['initiator_id']);
        if ($execution->waitingScopeId === null) {
            return new NodeExecutionContext($formJson, initiatorId: $initiatorId, formSchemaJson: $formSchemaJson);
        }

        $scope = $this->scopeStore->scope($instanceId, $execution->waitingScopeId);
        if ($scope['subflowReleaseId'] !== null) {
            return new NodeExecutionContext($formJson, subflowApproved: $execution->outcome === ApprovalOutcome::Approved, initiatorId: $initiatorId, formSchemaJson: $formSchemaJson);
        }

        $rows = $this->connection->fetchAllAssociative(
            'SELECT id, status FROM approval_flow_execution_branch WHERE scope_id = :scope ORDER BY id FOR UPDATE',
            ['scope' => Uuid::fromHexToBytes($scope['id'])],
        );
        $members = [];
        foreach ($rows as $row) {
            $members[Uuid::fromBytesToHex($row['id'])] = ApprovalExecutionBranchStatus::from($row['status']);
        }

        return new NodeExecutionContext($formJson, new ApprovalScopeSnapshot($scope['id'], $scope['generation'], $members), initiatorId: $initiatorId, formSchemaJson: $formSchemaJson);
    }
}
