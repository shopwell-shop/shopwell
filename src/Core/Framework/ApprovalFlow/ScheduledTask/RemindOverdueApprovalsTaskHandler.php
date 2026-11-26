<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\ScheduledTask;

use Psr\Log\LoggerInterface;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Timeout\ApprovalTaskTimeoutRunner;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\MessageQueue\ScheduledTask\ScheduledTaskCollection;
use Shopwell\Core\Framework\MessageQueue\ScheduledTask\ScheduledTaskHandler;
use Symfony\Component\Messenger\Attribute\AsMessageHandler;

/**
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\System\Payment\Transfer\PaymentTransferApprovalExecutionTest
 */
#[Package('framework')]
#[AsMessageHandler(handles: RemindOverdueApprovalsTask::class)]
final class RemindOverdueApprovalsTaskHandler extends ScheduledTaskHandler
{
    /**
     * @param EntityRepository<ScheduledTaskCollection> $scheduledTasks
     */
    public function __construct(EntityRepository $scheduledTasks, LoggerInterface $logger, private readonly ApprovalTaskTimeoutRunner $timeouts)
    {
        parent::__construct($scheduledTasks, $logger);
    }

    public function run(): void
    {
        $this->timeouts->run();
    }
}
