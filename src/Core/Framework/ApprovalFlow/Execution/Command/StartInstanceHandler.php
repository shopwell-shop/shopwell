<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Command;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionStore;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalFlowExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalReleaseLoader;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskCollection;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Filter\EqualsFilter;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalSerialProgressionTest
 */
#[Package('framework')]
class StartInstanceHandler implements ApprovalExecutionCommandHandler
{
    /**
     * @param EntityRepository<ApprovalTaskCollection> $tasks
     */
    public function __construct(
        private readonly ApprovalExecutionStore $store,
        private readonly ApprovalFlowExecutor $executor,
        private readonly ApprovalReleaseLoader $releases,
        private readonly EntityRepository $tasks,
    ) {
    }

    public function execute(ApprovalExecutionCommandContext $command): ApprovalInstanceStatus|ApprovalOutcome
    {
        $this->store->requireNotStarted($command->instanceId);
        $release = $this->releases->loadExecutable($command->releaseId);
        $this->store->createExecution($command->instanceId, $release->graph->startNodeId, null, null, null, 1, $command->context);
        $outcome = $this->executor->run($command, $release);
        if ($outcome !== null || !$this->hasTasks($command->instanceId, $command->context)) {
            throw ApprovalFlowException::invalidGraphPlan('The initial route must reach an approval node before completing.');
        }

        return ApprovalInstanceStatus::Running;
    }

    private function hasTasks(string $instanceId, Context $context): bool
    {
        $criteria = new Criteria();
        $criteria->addFilter(new EqualsFilter('execution.instanceId', $instanceId));
        $criteria->setLimit(1);

        return $this->tasks->searchIds($criteria, $context)->firstId() !== null;
    }
}
