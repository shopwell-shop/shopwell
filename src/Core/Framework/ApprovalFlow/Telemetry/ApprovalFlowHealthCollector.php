<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Telemetry;

use Doctrine\DBAL\Connection;
use Psr\Clock\ClockInterface;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceStore;
use Shopwell\Core\Framework\ApprovalFlow\Result\ApprovalResultDeliveryStatus;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Telemetry\Metrics\Metric\ConfiguredMetric;
use Shopwell\Core\Framework\Telemetry\Metrics\Metric\PeriodicMetricCollectorInterface;

/**
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Telemetry\ApprovalFlowHealthCollectorTest
 */
#[Package('framework')]
class ApprovalFlowHealthCollector implements PeriodicMetricCollectorInterface
{
    public function __construct(
        private readonly ApprovalInstanceStore $instances,
        private readonly Connection $connection,
        private readonly ClockInterface $clock,
    ) {
    }

    public function collect(): iterable
    {
        $backlog = $this->instances->progressionBacklog($this->clock->now());
        yield new ConfiguredMetric('approval_flow.progression.backlog.count', $backlog['count']);
        yield new ConfiguredMetric('approval_flow.progression.backlog.oldest', $backlog['oldestSeconds']);

        $failedDeliveries = (int) $this->connection->fetchOne(
            'SELECT COUNT(*) FROM approval_flow_outbox WHERE status = :failed',
            ['failed' => ApprovalResultDeliveryStatus::Failed->value],
        );
        yield new ConfiguredMetric('approval_flow.result.delivery.failed.count', $failedDeliveries);
    }
}
