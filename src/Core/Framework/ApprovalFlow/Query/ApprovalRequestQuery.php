<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Query;

use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Psr\Container\ContainerInterface;
use Shopwell\Core\Framework\Api\Context\AdminApiSource;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Diagnostics\GraphDiagnostics;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceStore;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Node\ApprovalNodeExecutionCollection;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Node\ApprovalNodeExecutionStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Operation\ApprovalOperationCollection;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Scope\ApprovalExecutionScopeCollection;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Scope\ApprovalExecutionScopeEntity;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskCompletionReason;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskStatus;
use Shopwell\Core\Framework\ApprovalFlow\Form\ApprovalFormResubmission;
use Shopwell\Core\Framework\ApprovalFlow\Release\ApprovalReleaseEntity;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestCollection;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestEntity;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestReminder;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestWithdrawalEvent;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Filter\EqualsAnyFilter;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Filter\EqualsFilter;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Filter\MultiFilter;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Sorting\FieldSorting;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;
use Shopwell\Core\System\User\UserCollection;
use Shopwell\Core\System\User\UserEntity;
use Symfony\Contracts\EventDispatcher\EventDispatcherInterface;

/**
 * Personal approval queries apply ownership before pagination and return explicit projections.
 *
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Query\ApprovalRequestQueryTest
 *
 * @phpstan-import-type GraphPayload from GraphDiagnostics
 * @phpstan-import-type InstanceDiagram from ApprovalDiagramReader
 *
 * @phpstan-type ExecutionSummary array{id: string, diagramId: string, nodeId: string, sequence: int, status: string, outcome: string|null}
 * @phpstan-type RequestSummary array{id: string, title: string, businessType: string, businessId: string, submissionRound: int, instanceId: string, initiatorId: string, initiatorName: string|null, dueAt?: string|null, createdAt: string|null, status: string, outcome: string|null, aggregateVersion: int}
 * @phpstan-type TaskSummary array{id: string, executionId: string, assigneeId: string, status: string, dueAt: ?string, blockedTaskId: ?string, afterTaskId: ?string}
 * @phpstan-type AddSignSummary array{taskId: string, addedTaskId: string, position: 'before'|'after', reason: string, addedAt: string|null, aggregateVersion: int}
 * @phpstan-type TransferSummary array{taskId: string, replacementTaskId: string, reason: string, transferredAt: string|null, aggregateVersion: int}
 * @phpstan-type ReturnSummary array{taskId: string, targetExecutionId: string, reason: string, returnedAt: string|null, aggregateVersion: int}
 * @phpstan-type WithdrawalSummary array{reason: string, withdrawnAt: string|null, aggregateVersion: int}
 * @phpstan-type DecisionSummary array{taskId: string, nodeId: string, assigneeId: string, decision: string, reason: string, decidedAt: string|null, aggregateVersion: int}
 */
#[Package('framework')]
class ApprovalRequestQuery
{
    /**
     * @param EntityRepository<ApprovalRequestCollection> $requests
     * @param EntityRepository<ApprovalNodeExecutionCollection> $executions
     * @param EntityRepository<ApprovalOperationCollection> $operations
     * @param EntityRepository<ApprovalExecutionScopeCollection> $scopes
     * @param EntityRepository<UserCollection> $users
     */
    public function __construct(
        private readonly EntityRepository $requests,
        private readonly EntityRepository $executions,
        private readonly EntityRepository $operations,
        private readonly ApprovalFormReader $forms,
        private readonly EntityRepository $users,
        private readonly Connection $connection,
        private readonly EntityRepository $scopes,
        private readonly ApprovalDiagramReader $diagrams,
        private readonly EventDispatcherInterface $events,
        private readonly ApprovalFormResubmission $resubmission,
        private readonly ContainerInterface $participantViews,
    ) {
    }

    /**
     * @return array{data: list<RequestSummary>, meta: array{total: int}}
     */
    public function search(ApprovalRequestView|string $view, int $limit, int $offset, ?ApprovalInstanceStatus $status, Context $context, string $term = ''): array
    {
        if (\is_string($view)) {
            $view = ApprovalRequestView::tryFrom($view) ?? $view;
        }
        $userId = $this->userId($context);
        $criteria = (new Criteria())
            ->addAssociation('instance.release')
            ->setLimit($limit)
            ->setOffset($offset)
            ->setTotalCountMode(Criteria::TOTAL_COUNT_MODE_EXACT)
            ->addSorting(new FieldSorting('createdAt', FieldSorting::DESCENDING), new FieldSorting('id', FieldSorting::DESCENDING));
        if ($view === ApprovalRequestView::Started) {
            $criteria->addFilter(new EqualsFilter('initiatorId', $userId));
        } elseif (\is_string($view)) {
            if (!$this->participantViews->has($view)) {
                throw ApprovalFlowException::invalidRequestQuery('Unknown personal approval view.');
            }
            $criteria->addFilter(new MultiFilter(MultiFilter::CONNECTION_AND, [
                new EqualsFilter('instance.executions.participants.recipientId', $userId),
                new EqualsFilter('instance.executions.participants.view', $view),
            ]));
        } else {
            $taskFilter = $view === ApprovalRequestView::Todo
                ? new EqualsAnyFilter('instance.executions.tasks.status', [ApprovalTaskStatus::Pending->value, ApprovalTaskStatus::Blocked->value])
                : new EqualsAnyFilter('instance.executions.tasks.completionReason', [
                    ApprovalTaskCompletionReason::DECISION,
                    ApprovalTaskCompletionReason::RETURNED,
                    ApprovalTaskCompletionReason::TRANSFERRED,
                ]);
            $criteria->addFilter(new MultiFilter(MultiFilter::CONNECTION_AND, [
                new EqualsFilter('instance.executions.tasks.assigneeId', $userId),
                $taskFilter,
            ]));
            if ($view === ApprovalRequestView::Todo) {
                $criteria->addFilter(new EqualsFilter('instance.status', ApprovalInstanceStatus::Running->value));
            }
        }
        if ($status !== null) {
            $criteria->addFilter(new EqualsFilter('instance.status', $status->value));
        }
        if ($term !== '') {
            $releaseIds = $this->findReleasesByTitle($term);
            $criteria->addFilter(new EqualsAnyFilter('instance.releaseId', $releaseIds));
        }
        $result = $this->requests->search($criteria, $context);
        $requests = $result->getEntities();
        $initiatorIds = $requests->map(static fn (ApprovalRequestEntity $request): string => $request->getInitiatorId());
        $initiators = $this->loadUsers(array_values($initiatorIds), $context);
        $deadlines = $view === ApprovalRequestView::Todo ? $this->pendingTaskDeadlines($requests, $userId) : [];
        $data = [];
        foreach ($requests as $request) {
            $summary = $this->summary($request, $initiators->get($request->getInitiatorId())?->getName());
            if ($view === ApprovalRequestView::Todo) {
                $summary['dueAt'] = $deadlines[$request->getInstanceId()] ?? null;
            }
            $data[] = $summary;
        }

        return [
            'data' => $data,
            'meta' => ['total' => $result->getTotal()],
        ];
    }

    /**
     * @return array{request: RequestSummary, nextReminderAt: string|null, canResubmitForm: bool, withdrawalAction: array{path: string, confirmationSnippet: string}|null, withdrawal: WithdrawalSummary|null, form: \stdClass, formLabels: \stdClass, formSections: list<array{id: string, title: string, fields: list<string>}>, participantNames: \stdClass, participantUsernames: \stdClass, diagrams: list<InstanceDiagram>, executions: list<ExecutionSummary>, tasks: list<TaskSummary>, decisions: list<DecisionSummary>, returns: list<ReturnSummary>, transfers: list<TransferSummary>, addSigns: list<AddSignSummary>}
     */
    public function detail(string $requestId, Context $context): array
    {
        $userId = $this->userId($context);
        $criteria = (new Criteria([$requestId]))->addAssociation('instance.release')->addAssociation('binding');
        $criteria->addFilter(new MultiFilter(MultiFilter::CONNECTION_OR, [
            new EqualsFilter('initiatorId', $userId),
            new EqualsFilter('instance.executions.participants.recipientId', $userId),
            new EqualsFilter('instance.executions.tasks.assigneeId', $userId),
        ]));
        $request = $this->requests->search($criteria, $context)->getEntities()->first();
        if ($request === null) {
            throw ApprovalFlowException::requestNotFound($requestId);
        }

        $executionCriteria = (new Criteria())
            ->addFilter(new EqualsFilter('instanceId', $request->getInstanceId()))
            ->addSorting(new FieldSorting('sequence'))
            ->addAssociation('branch')
            ->addAssociation('tasks');
        $executionCriteria->getAssociation('participants')->addFilter(new EqualsFilter('recipientId', $userId));
        $executionCriteria->getAssociation('tasks')->addSorting(new FieldSorting('id'));
        $executions = $this->executions->search($executionCriteria, $context)->getEntities();
        $operationCriteria = (new Criteria())->addFilter(
            new EqualsFilter('instanceId', $request->getInstanceId()),
            new EqualsAnyFilter('operation', [
                ApprovalInstanceStore::WITHDRAW,
                ApprovalInstanceStore::DECIDE,
                ApprovalInstanceStore::RETURN_APPROVAL,
                ApprovalInstanceStore::TRANSFER_TASK,
                ApprovalInstanceStore::ADD_SIGN,
                ApprovalInstanceStore::APPROVE_AND_ADD_SIGN,
            ]),
        );
        $operations = $this->operations->search($operationCriteria, $context)->getEntities();

        [$diagramIds, $releases] = $this->diagramScopes($request, $executions, $context);
        $takenConnections = [];
        $steps = [];
        $tasks = [];
        $assignments = [];
        foreach ($executions as $execution) {
            $scope = $execution->getScopeId() ?? '';
            $diagramId = $diagramIds[$scope];
            foreach ([$execution->getIncomingConnectionId(), $execution->getBranch()?->getArrivalConnectionId()] as $edgeId) {
                if ($edgeId !== null) {
                    $takenConnections[$diagramId][$edgeId] = $edgeId;
                }
            }
            $steps[] = [
                'id' => $execution->getId(), 'diagramId' => $diagramId, 'nodeId' => $execution->getNodeId(),
                'sequence' => $execution->getSequence(), 'status' => $execution->getStatus()->value, 'outcome' => $execution->getOutcome()?->value,
            ];
            $executionTasks = $execution->getTasks();
            \assert($executionTasks !== null);
            $hasGrant = (bool) $execution->getParticipants()?->count();
            $assigned = false;
            foreach ($executionTasks as $task) {
                $assigned = $assigned || $task->getAssigneeId() === $userId;
                $tasks[] = [
                    'id' => $task->getId(),
                    'executionId' => $execution->getId(),
                    'assigneeId' => $task->getAssigneeId(),
                    'status' => $task->getStatus()->value,
                    'dueAt' => $task->getDueAt()?->format(\DateTimeInterface::RFC3339_EXTENDED),
                    'blockedTaskId' => $task->getBlockedTaskId(),
                    'afterTaskId' => $task->getAfterTaskId(),
                ];
            }
            if ($assigned || $hasGrant) {
                $release = $releases[$diagramId];
                $assignments[$release->getId()] ??= [
                    'contractJson' => $release->getContractJson(),
                    'nodePlanJson' => $release->getNodePlanJson(),
                    'nodeIds' => [],
                ];
                $assignments[$release->getId()]['nodeIds'][] = $execution->getNodeId();
                if ($hasGrant) {
                    $assignments[$release->getId()]['grantedNodes'][$execution->getNodeId()] = true;
                }
            }
        }

        $form = $request->getInitiatorId() === $userId
            ? json_decode($request->getFormJson(), flags: \JSON_THROW_ON_ERROR)
            : $this->forms->read($request->getFormJson(), $assignments);
        \assert($form instanceof \stdClass);
        $binding = $request->getBinding();
        \assert($binding !== null);
        $participants = $this->loadUsers([$request->getInitiatorId(), ...array_column($tasks, 'assigneeId')], $context);
        $history = $this->taskHistory($executions, $operations);
        $withdrawalAction = null;
        $nextReminderAt = null;
        if ($request->getInitiatorId() === $userId && $request->getInstance()?->getStatus() === ApprovalInstanceStatus::Running) {
            if ($request->getLastRemindedAt() !== null) {
                $nextReminderAt = ApprovalRequestReminder::nextReminderAt($request->getLastRemindedAt());
            }
            $event = new ApprovalRequestWithdrawalEvent($request, $binding, $context);
            $this->events->dispatch($event);
            $withdrawalAction = $event->getAction();
        }

        return [
            'request' => $this->summary($request, $participants->get($request->getInitiatorId())?->getName()),
            'nextReminderAt' => $nextReminderAt?->format(\DateTimeInterface::RFC3339_EXTENDED),
            'canResubmitForm' => $this->resubmission->isAvailable($request, $context),
            'withdrawalAction' => $withdrawalAction,
            'withdrawal' => $history['withdrawal'],
            'form' => $form,
            'formLabels' => $this->forms->labels($form, $binding->getFormSchema()),
            'formSections' => $this->forms->sections($form, $binding->getFormSchema()),
            ...$this->participantNames($participants),
            'diagrams' => $this->diagrams->read($releases, $takenConnections),
            'executions' => $steps,
            'tasks' => $tasks,
            'decisions' => $history['decisions'],
            'returns' => $history['returns'],
            'transfers' => $history['transfers'],
            'addSigns' => $history['addSigns'],
        ];
    }

    /**
     * Parallel branches share their enclosing drawing. Each subflow invocation gets its own progress overlay.
     *
     * @return array{array<string, string>, array<string, ApprovalReleaseEntity>}
     */
    private function diagramScopes(ApprovalRequestEntity $request, ApprovalNodeExecutionCollection $executions, Context $context): array
    {
        $rootRelease = $request->getInstance()?->getRelease();
        \assert($rootRelease !== null);
        $rootId = $request->getInstanceId();
        $scopes = null;
        $diagramIds = ['' => $rootId];
        $releases = [$rootId => $rootRelease];
        foreach ($executions as $execution) {
            $scope = $execution->getScopeId() ?? '';
            if (isset($diagramIds[$scope])) {
                continue;
            }
            $scopes ??= $this->scopes->search(
                (new Criteria())->addFilter(new EqualsFilter('instanceId', $rootId))->addAssociation('subflowRelease'),
                $context,
            )->getEntities();
            $subflow = $this->subflowScope($scopes, $scope);
            $diagramIds[$scope] = $subflow?->getId() ?? $rootId;
            if ($subflow !== null) {
                $release = $subflow->getSubflowRelease();
                \assert($release !== null);
                $releases[$subflow->getId()] = $release;
            }
        }

        return [$diagramIds, $releases];
    }

    private function subflowScope(ApprovalExecutionScopeCollection $scopes, string $scopeId): ?ApprovalExecutionScopeEntity
    {
        do {
            $scope = $scopes->get($scopeId) ?? throw ApprovalFlowException::invalidExecutionScope($scopeId, 'The scope does not belong to this instance.');
            if ($scope->getSubflowReleaseId() !== null) {
                return $scope;
            }
            $scopeId = $scope->getParentId();
        } while ($scopeId !== null);

        return null;
    }

    /**
     * @return array{withdrawal: WithdrawalSummary|null, decisions: list<DecisionSummary>, returns: list<ReturnSummary>, transfers: list<TransferSummary>, addSigns: list<AddSignSummary>}
     */
    private function taskHistory(ApprovalNodeExecutionCollection $executions, ApprovalOperationCollection $operations): array
    {
        $withdrawal = null;
        $receipts = [];
        foreach ($operations as $operation) {
            if ($operation->getOperation() === ApprovalInstanceStore::WITHDRAW) {
                $withdrawal = [
                    'reason' => $operation->getReason(),
                    'withdrawnAt' => $operation->getCreatedAt()?->format(\DATE_ATOM),
                    'aggregateVersion' => $operation->getAggregateVersion(),
                ];
                continue;
            }
            $receipts[$operation->getCommandId()] = $operation;
        }

        $decisions = [];
        $returns = [];
        $transfers = [];
        $addSigns = [];
        foreach ($executions as $execution) {
            $executionTasks = $execution->getTasks();
            \assert($executionTasks !== null);
            foreach ($executionTasks as $task) {
                $blockedTaskId = $task->getBlockedTaskId();
                $sourceTaskId = $blockedTaskId ?? $task->getAfterTaskId();
                $addition = $task->getAddedByCommandId();
                if ($addition !== null) {
                    \assert($sourceTaskId !== null);
                    $receipt = $receipts[$addition];
                    $addSigns[] = [
                        'taskId' => $sourceTaskId,
                        'position' => $blockedTaskId === null ? 'after' : 'before',
                        'addedTaskId' => $task->getId(),
                        'reason' => $receipt->getReason(),
                        'addedAt' => $receipt->getCreatedAt()?->format(\DATE_ATOM),
                        'aggregateVersion' => $receipt->getAggregateVersion(),
                    ];
                }

                $replacedId = $task->getReplacesTaskId();
                if ($replacedId !== null) {
                    $replaced = $executionTasks->get($replacedId);
                    \assert($replaced !== null);
                    $commandId = $replaced->getCompletionCommandId();
                    \assert($commandId !== null);
                    $receipt = $receipts[$commandId];
                    $transfers[] = [
                        'taskId' => $replacedId,
                        'replacementTaskId' => $task->getId(),
                        'reason' => $receipt->getReason(),
                        'transferredAt' => $receipt->getCreatedAt()?->format(\DATE_ATOM),
                        'aggregateVersion' => $receipt->getAggregateVersion(),
                    ];
                }

                if ($task->getCompletionReason() === ApprovalTaskCompletionReason::RETURNED) {
                    $commandId = $task->getCompletionCommandId();
                    $target = $execution->getReturnTargetId();
                    \assert($commandId !== null && $target !== null);
                    $receipt = $receipts[$commandId];
                    $returns[] = [
                        'taskId' => $task->getId(),
                        'targetExecutionId' => $target,
                        'reason' => $receipt->getReason(),
                        'returnedAt' => $receipt->getCreatedAt()?->format(\DATE_ATOM),
                        'aggregateVersion' => $receipt->getAggregateVersion(),
                    ];
                    continue;
                }

                if (!\in_array($task->getStatus(), [ApprovalTaskStatus::Approved, ApprovalTaskStatus::Rejected], true)) {
                    continue;
                }
                $commandId = $task->getCompletionCommandId();
                \assert($commandId !== null);
                $receipt = $receipts[$commandId];
                $decisions[] = [
                    'taskId' => $task->getId(), 'nodeId' => $execution->getNodeId(), 'assigneeId' => $task->getAssigneeId(),
                    'decision' => $task->getStatus()->value, 'reason' => $receipt->getReason(), 'decidedAt' => $receipt->getCreatedAt()?->format(\DATE_ATOM),
                    'aggregateVersion' => $receipt->getAggregateVersion(),
                ];
            }
        }
        usort($decisions, static fn (array $first, array $second): int => $first['aggregateVersion'] <=> $second['aggregateVersion']);
        usort($returns, static fn (array $first, array $second): int => $first['aggregateVersion'] <=> $second['aggregateVersion']);
        usort($transfers, static fn (array $first, array $second): int => $first['aggregateVersion'] <=> $second['aggregateVersion']);
        usort($addSigns, static fn (array $first, array $second): int => $first['aggregateVersion'] <=> $second['aggregateVersion']);

        return [
            'withdrawal' => $withdrawal,
            'decisions' => $decisions,
            'returns' => $returns,
            'transfers' => $transfers,
            'addSigns' => $addSigns,
        ];
    }

    /**
     * @return RequestSummary
     */
    private function summary(ApprovalRequestEntity $request, ?string $initiatorName): array
    {
        $instance = $request->getInstance();
        \assert($instance !== null);
        $release = $instance->getRelease();
        \assert($release !== null);
        /** @var GraphPayload $graph */
        $graph = json_decode($release->getGraphJson(), flags: \JSON_THROW_ON_ERROR);

        return [
            'id' => $request->getId(),
            'title' => $graph->meta->name,
            'businessType' => $request->getBusinessType(),
            'businessId' => $request->getBusinessId(),
            'submissionRound' => $request->getSubmissionRound(),
            'instanceId' => $request->getInstanceId(),
            'initiatorId' => $request->getInitiatorId(),
            'initiatorName' => $initiatorName,
            'createdAt' => $request->getCreatedAt()?->format(\DATE_ATOM),
            'status' => $instance->getStatus()->value,
            'outcome' => $instance->getOutcome()?->value,
            'aggregateVersion' => $instance->getAggregateVersion(),
        ];
    }

    /**
     * @return array<string, string> Earliest actionable deadline by instance ID.
     */
    private function pendingTaskDeadlines(ApprovalRequestCollection $requests, string $userId): array
    {
        if ($requests->count() === 0) {
            return [];
        }

        $instanceIds = $requests->map(static fn (ApprovalRequestEntity $request): string => $request->getInstanceId());
        $rows = $this->connection->fetchAllKeyValue(
            <<<'SQL'
                SELECT execution.instance_id, MIN(task.due_at)
                FROM approval_flow_execution execution
                INNER JOIN approval_flow_task task ON task.execution_id = execution.id
                WHERE execution.instance_id IN (:ids) AND execution.status = :awaiting
                  AND task.assignee_id = :user AND task.status = :pending AND task.due_at IS NOT NULL
                GROUP BY execution.instance_id
                SQL,
            [
                'ids' => Uuid::fromHexToBytesList(array_values($instanceIds)),
                'awaiting' => ApprovalNodeExecutionStatus::AwaitingApproval->value,
                'user' => Uuid::fromHexToBytes($userId),
                'pending' => ApprovalTaskStatus::Pending->value,
            ],
            ['ids' => ArrayParameterType::BINARY],
        );

        $deadlines = [];
        foreach ($rows as $instanceId => $date) {
            $deadlines[Uuid::fromBytesToHex($instanceId)] = (new \DateTimeImmutable($date, new \DateTimeZone('UTC')))->format(\DateTimeInterface::RFC3339_EXTENDED);
        }

        return $deadlines;
    }

    /**
     * @return list<string>
     */
    private function findReleasesByTitle(string $term): array
    {
        // Only the title is visible in the list. The rest of the frozen graph can contain private configuration.
        $ids = $this->connection->fetchFirstColumn(
            <<<'SQL'
                SELECT id
                FROM approval_flow_release
                WHERE LOCATE(
                    :term,
                    CONVERT(JSON_UNQUOTE(JSON_EXTRACT(graph_json, '$.meta.name')) USING utf8mb4) COLLATE utf8mb4_unicode_ci
                ) > 0
                SQL,
            ['term' => $term],
        );

        return array_map(static fn (string $id): string => Uuid::fromBytesToHex($id), $ids);
    }

    /**
     * @param list<string> $ids
     */
    private function loadUsers(array $ids, Context $context): UserCollection
    {
        if ($ids === []) {
            return new UserCollection();
        }

        $criteria = new Criteria(array_values(array_unique($ids)));

        return $this->users->search($criteria, $context)->getEntities();
    }

    /**
     * @return array{participantNames: \stdClass, participantUsernames: \stdClass}
     */
    private function participantNames(UserCollection $participants): array
    {
        $names = $participants->map(static fn (UserEntity $user): string => $user->getName());
        $counts = array_count_values($names);
        $usernames = [];
        foreach ($participants as $user) {
            if ($counts[$user->getName()] > 1) {
                $usernames[$user->getId()] = $user->getUsername();
            }
        }

        return [
            'participantNames' => (object) $names,
            'participantUsernames' => (object) $usernames,
        ];
    }

    private function userId(Context $context): string
    {
        $source = $context->getSource();
        if (!$source instanceof AdminApiSource || !$source->isDirectUser()) {
            throw ApprovalFlowException::requestActorRequired();
        }

        return $source->getUserId();
    }
}
