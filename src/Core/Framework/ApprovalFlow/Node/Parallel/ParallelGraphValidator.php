<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Parallel;

use Shopwell\Core\Framework\ApprovalFlow\Diagnostics\GraphDiagnostics;
use Shopwell\Core\Framework\ApprovalFlow\Diagnostics\GraphTopologyValidator;
use Shopwell\Core\Framework\ApprovalFlow\Diagnostics\GraphViolation;
use Shopwell\Core\Framework\ApprovalFlow\Diagnostics\ViolationCategory;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\CoreNodeType;
use Shopwell\Core\Framework\Log\Package;

/**
 * @phpstan-import-type GraphPayload from GraphDiagnostics
 * @phpstan-import-type Node from GraphDiagnostics
 *
 * @internal
 */
#[Package('framework')]
class ParallelGraphValidator implements GraphTopologyValidator
{
    public function validate(\stdClass $graph): iterable
    {
        $nodes = array_column($graph->nodes, null, 'id');
        $splits = [];
        $joins = [];
        foreach ($graph->nodes as $index => $node) {
            if ($node->type === ParallelSplitConfiguration::TYPE && $node->typeVersion === ParallelSplitConfiguration::VERSION) {
                $splits[$index] = $node;
            } elseif ($node->type === ParallelJoinConfiguration::TYPE && $node->typeVersion === ParallelJoinConfiguration::VERSION) {
                $joins[$node->id] = $index;
            }
        }
        if ($splits === [] && $joins === []) {
            return;
        }

        $outgoing = [];
        $incoming = [];
        foreach ($graph->connections as $index => $connection) {
            $outgoing[$connection->source][] = $index;
            $incoming[$connection->target][] = $index;
        }

        foreach ($splits as $index => $split) {
            /** @var object{joinNodeId: string}&\stdClass $configuration */
            $configuration = $split->config;
            $join = $configuration->joinNodeId;
            if (!isset($joins[$join])) {
                yield new GraphViolation(ViolationCategory::Draft, 'parallel_split_pair', "/nodes/$index/config/joinNodeId", 'Each parallel split needs its own parallel join.');

                continue;
            }

            $joinIndex = $joins[$join];
            unset($joins[$join]);
            $routes = [];
            foreach ($split->ports as $portIndex => $port) {
                if ($port->direction !== 'output') {
                    continue;
                }
                $connections = array_filter(
                    $outgoing[$split->id] ?? [],
                    static fn (int $edge): bool => $graph->connections[$edge]->sourcePort === $port->id,
                );
                if (\count($connections) !== 1) {
                    yield new GraphViolation(ViolationCategory::Draft, 'parallel_split_output', "/nodes/$index/ports/$portIndex", 'Connect exactly one branch to this parallel output.');

                    continue;
                }

                $routes[] = $connections[array_key_first($connections)];
            }
            if (\count($outgoing[$join] ?? []) !== 1) {
                yield new GraphViolation(ViolationCategory::Draft, 'parallel_join_output', "/nodes/$joinIndex", 'Connect the parallel join to one following step.');
            }
            if (\count($routes) !== \count(ParallelSplitConfiguration::OUTPUT_PORTS)) {
                continue;
            }

            $region = [$join => true];
            foreach ($routes as $route) {
                $branch = $this->traceBranch($graph, $route, $join, $nodes, $outgoing, $region);
                if ($branch instanceof GraphViolation) {
                    yield $branch;

                    continue 2;
                }
                $region += $branch;
            }

            foreach (array_keys($region) as $id) {
                foreach ($incoming[$id] ?? [] as $edge) {
                    $source = $graph->connections[$edge]->source;
                    if ($source !== $split->id && !isset($region[$source])) {
                        yield new GraphViolation(ViolationCategory::Draft, 'parallel_branch_entry', "/connections/$edge/target", 'Enter this parallel branch through its split.');
                    }
                }
            }
        }

        foreach ($joins as $index) {
            yield new GraphViolation(ViolationCategory::Draft, 'parallel_join_pair', "/nodes/$index", 'A parallel join needs a paired split.');
        }
    }

    /**
     * @param GraphPayload $graph
     * @param array<string, Node> $nodes
     * @param array<string, list<int>> $outgoing
     * @param array<string, true> $region
     *
     * @return array<string, true>|GraphViolation
     */
    private function traceBranch(\stdClass $graph, int $route, string $join, array $nodes, array $outgoing, array $region): array|GraphViolation
    {
        $branch = [];
        $pending = [$route];
        while ($pending !== []) {
            $edge = array_pop($pending);
            $target = $graph->connections[$edge]->target;
            if ($target === $join || isset($branch[$target])) {
                continue;
            }
            if (isset($region[$target])) {
                return new GraphViolation(ViolationCategory::Draft, 'parallel_branch_overlap', "/connections/$edge/target", 'Parallel branches must remain separate until the join.');
            }
            if ($nodes[$target]->type === CoreNodeType::END || !isset($outgoing[$target])) {
                return new GraphViolation(ViolationCategory::Draft, 'parallel_branch_escapes', "/connections/$edge/target", 'This path must reach its parallel join.');
            }

            $branch[$target] = true;
            array_push($pending, ...$outgoing[$target]);
        }

        return $branch;
    }
}
