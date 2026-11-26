<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Parallel;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingValidationEvent;
use Shopwell\Core\Framework\ApprovalFlow\Diagnostics\GraphDiagnostics;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionGraph;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\CoreNodeType;
use Shopwell\Core\Framework\Log\Package;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;

/**
 * @phpstan-import-type GraphPayload from GraphDiagnostics
 *
 * @internal
 */
#[Package('framework')]
class ParallelBindingSubscriber implements EventSubscriberInterface
{
    /**
     * @return array<string, string>
     */
    public static function getSubscribedEvents(): array
    {
        return [ApprovalBindingValidationEvent::class => 'validate'];
    }

    public function validate(ApprovalBindingValidationEvent $event): void
    {
        /** @var GraphPayload $graph */
        $graph = json_decode($event->graphJson, flags: \JSON_THROW_ON_ERROR);
        $splits = [];
        $joins = [];
        $start = $end = '';
        foreach ($graph->nodes as $node) {
            if ($node->type === ParallelSplitConfiguration::TYPE) {
                /** @var object{joinNodeId: string}&\stdClass $configuration */
                $configuration = $node->config;
                $splits[$node->id] = $configuration->joinNodeId;
            } elseif ($node->type === ParallelJoinConfiguration::TYPE) {
                $joins[$node->id] = true;
            } elseif ($node->type === CoreNodeType::START) {
                $start = $node->id;
            } elseif ($node->type === CoreNodeType::END) {
                $end = $node->id;
            }
        }
        if ($splits === [] && $joins === []) {
            return;
        }

        $executionGraph = new ApprovalExecutionGraph($graph->id, $start, $end, $graph);
        $incoming = [];
        foreach ($graph->connections as $connection) {
            $incoming[$connection->target][] = $connection->source;
        }

        foreach ($splits as $split => $join) {
            $split = (string) $split;
            if (!isset($joins[$join])) {
                throw ApprovalFlowException::invalidExecutionScope($split, 'Each parallel split requires its own parallel join.');
            }
            unset($joins[$join]);

            $routes = [];
            foreach (ParallelSplitConfiguration::OUTPUT_PORTS as $port) {
                $branch = $executionGraph->successors($split, [$port]);
                if (\count($branch) !== 1) {
                    throw ApprovalFlowException::invalidExecutionScope($split, 'Each parallel output must start one branch.');
                }
                $routes[] = $branch[0];
            }
            $executionGraph->validateScope($split, $join, $routes, []);
            $executionGraph->successors($join);
            $this->validateEntry($split, $join, $start, $incoming);
        }

        if ($joins !== []) {
            throw ApprovalFlowException::invalidExecutionScope((string) array_key_first($joins), 'A parallel join requires a paired split.');
        }
    }

    /**
     * @param array<string, list<string>> $incoming
     */
    private function validateEntry(string $split, string $join, string $start, array $incoming): void
    {
        $pending = [$join];
        $visited = [];
        while ($pending !== []) {
            $id = array_pop($pending);
            if ($id === $split || isset($visited[$id])) {
                continue;
            }
            if ($id === $start) {
                throw ApprovalFlowException::invalidExecutionScope($split, 'A parallel join must be reached through its split.');
            }

            $visited[$id] = true;
            array_push($pending, ...$incoming[$id]);
        }
    }
}
