<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Task;

use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\Assignee\ApprovalAssigneeSource;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\ApprovalNodeConfiguration;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;
use Symfony\Component\DependencyInjection\ServiceLocator;

/**
 * Collects the task members before any approval tasks are written.
 *
 * @internal
 */
#[Package('framework')]
class ApprovalAssigneeResolver
{
    /**
     * @param ServiceLocator<ApprovalAssigneeSource> $sources
     */
    public function __construct(private readonly Connection $connection, private readonly ServiceLocator $sources)
    {
    }

    /**
     * @return non-empty-list<string>
     */
    public function resolveAssignees(ApprovalNodeConfiguration $configuration, NodeExecutionContext $context): array
    {
        $userIds = $configuration->userIds;
        foreach ($configuration->sources as $source) {
            $handler = $this->sources->get($source->identity);
            $options = json_decode($source->optionsJson, flags: \JSON_THROW_ON_ERROR);
            array_push($userIds, ...$handler->resolve($options, $context));
        }
        $userIds = array_values(array_unique($userIds));
        if ($userIds === []) {
            throw ApprovalFlowException::emptyApprovalAssignees();
        }
        if ($configuration->policy === ApprovalNodeConfiguration::SINGLE && \count($userIds) > 1) {
            throw ApprovalFlowException::singleApprovalAssigneeRequired();
        }

        foreach ($userIds as $userId) {
            if (!Uuid::isValid($userId)) {
                throw ApprovalFlowException::assigneeUnavailable($userId);
            }
        }

        // Read current account status and hold the account rows until the instance command commits.
        $users = $this->connection->fetchAllKeyValue(
            'SELECT id, active FROM `user` WHERE id IN (:ids) ORDER BY id LOCK IN SHARE MODE',
            ['ids' => Uuid::fromHexToBytesList($userIds)],
            ['ids' => ArrayParameterType::BINARY],
        );
        foreach ($userIds as $userId) {
            if (!(bool) ($users[Uuid::fromHexToBytes($userId)] ?? false)) {
                throw ApprovalFlowException::assigneeUnavailable($userId);
            }
        }

        return $userIds;
    }
}
