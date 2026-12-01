<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Scope;

use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionState;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Branch\ApprovalExecutionBranchStatus;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * @phpstan-type Scope array{id: string, parentId: ?string, generation: int, joinNodeId: string, status: ApprovalExecutionScopeStatus, subflowReleaseId: ?string}
 *
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalParallelExecutionTest
 */
#[Package('framework')]
class ApprovalExecutionScopeStore
{
    public function __construct(
        private readonly Connection $connection,
    ) {
    }

    public function releaseId(string $instanceId, ?string $scopeId, string $rootReleaseId): string
    {
        while ($scopeId !== null) {
            $scope = $this->scope($instanceId, $scopeId);
            if ($scope['subflowReleaseId'] !== null) {
                return $scope['subflowReleaseId'];
            }
            $scopeId = $scope['parentId'];
        }

        return $rootReleaseId;
    }

    /**
     * @return list<string>
     */
    public function enclosingScopeBoundaries(string $instanceId, ?string $scopeId): array
    {
        $boundaries = [];
        while ($scopeId !== null) {
            $scope = $this->scope($instanceId, $scopeId);
            if ($scope['subflowReleaseId'] !== null) {
                break;
            }
            $boundaries[] = $scope['joinNodeId'];
            $scopeId = $scope['parentId'];
        }

        return $boundaries;
    }

    public function requireActive(string $instanceId, ApprovalExecutionState $execution): void
    {
        $scopeId = $execution->scopeId;
        if ($scopeId !== null) {
            $scope = $this->scope($instanceId, $scopeId);
            if ($scope['generation'] !== $execution->generation || !$this->hasActiveLane($scope, $execution->branchId)) {
                throw ApprovalFlowException::invalidExecutionScope($execution->nodeId, 'The execution is not an active member of this scope generation.');
            }
            while (true) {
                if ($scope['status'] !== ApprovalExecutionScopeStatus::Open) {
                    throw ApprovalFlowException::invalidExecutionScope($execution->nodeId, 'An enclosing scope has already closed.');
                }
                if ($scope['parentId'] === null) {
                    break;
                }
                $scope = $this->scope($instanceId, $scope['parentId']);
            }
        }
        if ($execution->waitingScopeId !== null && $this->scope($instanceId, $execution->waitingScopeId)['status'] !== ApprovalExecutionScopeStatus::Open) {
            throw ApprovalFlowException::invalidExecutionScope($execution->nodeId, 'The awaited scope has already closed.');
        }
    }

    /**
     * @return Scope
     */
    public function scope(string $instanceId, string $scopeId): array
    {
        $row = $this->connection->fetchAssociative('SELECT parent_id, generation, join_node_id, status, subflow_release_id FROM approval_flow_execution_scope WHERE instance_id = :instance AND id = :id FOR UPDATE', ['instance' => Uuid::fromHexToBytes($instanceId), 'id' => Uuid::fromHexToBytes($scopeId)]);
        if ($row === false) {
            throw ApprovalFlowException::invalidExecutionScope($scopeId, 'The scope does not belong to this instance.');
        }

        return [
            'id' => $scopeId,
            'parentId' => $row['parent_id'] === null ? null : Uuid::fromBytesToHex($row['parent_id']),
            'generation' => (int) $row['generation'],
            'joinNodeId' => $row['join_node_id'],
            'status' => ApprovalExecutionScopeStatus::from($row['status']),
            'subflowReleaseId' => $row['subflow_release_id'] === null ? null : Uuid::fromBytesToHex($row['subflow_release_id']),
        ];
    }

    /**
     * @param Scope $scope
     */
    private function hasActiveLane(array $scope, ?string $branchId): bool
    {
        if ($scope['subflowReleaseId'] !== null) {
            return $branchId === null;
        }
        if ($branchId === null) {
            return false;
        }

        return $this->connection->fetchOne(
            'SELECT id FROM approval_flow_execution_branch WHERE id = :branch AND scope_id = :scope AND status = :status FOR UPDATE',
            ['branch' => Uuid::fromHexToBytes($branchId), 'scope' => Uuid::fromHexToBytes($scope['id']), 'status' => ApprovalExecutionBranchStatus::Pending->value],
        ) !== false;
    }
}
