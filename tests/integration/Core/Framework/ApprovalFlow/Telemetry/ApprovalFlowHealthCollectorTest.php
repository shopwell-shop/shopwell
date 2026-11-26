<?php declare(strict_types=1);

namespace Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Telemetry;

use Doctrine\DBAL\Connection;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceStore;
use Shopwell\Core\Framework\ApprovalFlow\Telemetry\ApprovalFlowHealthCollector;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Test\TestCaseBase\DatabaseTransactionBehaviour;
use Shopwell\Core\Framework\Test\TestCaseBase\KernelTestBehaviour;
use Shopwell\Core\Framework\Uuid\Uuid;
use Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\_fixtures\InstanceFixture;
use Symfony\Component\Clock\MockClock;

/**
 * @internal
 */
#[Package('framework')]
class ApprovalFlowHealthCollectorTest extends TestCase
{
    use DatabaseTransactionBehaviour;
    use KernelTestBehaviour;

    public function testBacklogCountsEachUnadvancedGroupInRunningInstances(): void
    {
        $container = static::getContainer();
        $connection = $container->get(Connection::class);
        $releaseId = InstanceFixture::publish($container);
        $running = InstanceFixture::create($connection, $releaseId, ApprovalInstanceStatus::Running);
        $suspended = InstanceFixture::create($connection, $releaseId, ApprovalInstanceStatus::Suspended);
        $collector = new ApprovalFlowHealthCollector(
            $container->get(ApprovalInstanceStore::class),
            $connection,
            new MockClock('2026-11-20 12:01:15.500 UTC'),
        );

        foreach ([
            [$running, 1, 'completed', 'approved', 0, '2026-11-20 12:00:00.000'],
            [$running, 2, 'completed', 'approved', 0, '2026-11-20 12:01:00.000'],
            [$running, 3, 'completed', 'approved', 1, '2026-11-19 00:00:00.000'],
            [$running, 4, 'awaiting_approval', null, 0, '2026-11-19 00:00:00.000'],
            [$suspended, 1, 'completed', 'approved', 0, '2026-11-19 00:00:00.000'],
        ] as [$instanceId, $sequence, $status, $outcome, $advanced, $updatedAt]) {
            $connection->insert('approval_flow_execution', [
                'id' => Uuid::fromHexToBytes(Uuid::randomHex()),
                'instance_id' => Uuid::fromHexToBytes($instanceId),
                'sequence' => $sequence,
                'node_id' => 'review',
                'status' => $status,
                'outcome' => $outcome,
                'advanced' => $advanced,
                'approval_policy' => 'core:single',
                'created_at' => '2026-11-18 10:00:00.000',
                'updated_at' => $updatedAt,
            ]);
        }

        $metrics = array_column(iterator_to_array($collector->collect(), preserve_keys: false), 'value', 'name');
        static::assertSame(2, $metrics['approval_flow.progression.backlog.count']);
        static::assertSame(75.5, $metrics['approval_flow.progression.backlog.oldest']);
    }
}
