<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution;

use Psr\Clock\ClockInterface;
use Psr\Log\LoggerInterface;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceService;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceStore;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Telemetry\Metrics\Meter;
use Shopwell\Core\Framework\Telemetry\Metrics\Metric\ConfiguredMetric;
use Symfony\Component\Clock\NativeClock;

/**
 * Resumes committed approval outcomes across the instance's active execution frontier without borrowing a personal decision's transaction or identity.
 *
 * @phpstan-import-type ProgressionCandidate from ApprovalInstanceStore
 *
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalProgressionRunnerTest
 */
#[Package('framework')]
class ApprovalProgressionRunner
{
    private const BATCH_SIZE = 100;

    public function __construct(
        private readonly ApprovalInstanceStore $store,
        private readonly ApprovalInstanceService $instances,
        private readonly LoggerInterface $logger,
        private readonly ?Meter $meter = null,
        private readonly ClockInterface $clock = new NativeClock(),
    ) {
    }

    public function __invoke(ProgressApprovalInstanceMessage $message): void
    {
        $this->progressInstance($this->store->nextProgression($message->instanceId), Context::createCLIContext());
    }

    public function run(): void
    {
        $after = null;
        $context = Context::createCLIContext();
        do {
            $pending = $this->store->pendingProgressions($after, self::BATCH_SIZE);
            foreach ($pending as $candidate) {
                // Advance the cursor on failure too, so one broken deployment cannot starve later instances.
                $after = $candidate['instanceId'];
                $this->progressInstance($candidate, $context);
            }
        } while (\count($pending) === self::BATCH_SIZE);
    }

    /**
     * @param ProgressionCandidate|null $candidate
     */
    private function progressInstance(?array $candidate, Context $context): void
    {
        while ($candidate !== null) {
            try {
                $this->instances->progress(
                    $candidate['instanceId'],
                    $candidate['executionId'],
                    $candidate['executionId'],
                    $candidate['version'],
                    $context,
                );
            } catch (\Throwable $exception) {
                if (!$exception instanceof ApprovalFlowException || $exception->getErrorCode() !== ApprovalFlowException::INSTANCE_VERSION_CONFLICT) {
                    $this->logger->error('Approval progression failed.', [
                        'instanceId' => $candidate['instanceId'],
                        'executionId' => $candidate['executionId'],
                        'commandId' => $candidate['executionId'],
                        'releaseId' => $candidate['releaseId'],
                        'exception' => $exception,
                    ]);
                }

                return;
            }

            $completedAt = $candidate['completedAt'];
            if ($completedAt !== null) {
                $this->meter?->emit(new ConfiguredMetric('approval_flow.progression.delay', function () use ($completedAt): float {
                    $completed = new \DateTimeImmutable($completedAt, new \DateTimeZone('UTC'));

                    return max(0.0, (float) $this->clock->now()->format('U.v') - (float) $completed->format('U.v'));
                }));
            }
            $candidate = $this->store->nextProgression($candidate['instanceId']);
        }
    }
}
