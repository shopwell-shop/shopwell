<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Query;

use Shopwell\Core\Framework\ApprovalFlow\Diagnostics\GraphDiagnostics;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Registry\NodeTypeRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionNodeConfiguration;
use Shopwell\Core\Framework\ApprovalFlow\Release\ApprovalReleaseEntity;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 *
 * @phpstan-import-type GraphPayload from GraphDiagnostics
 * @phpstan-import-type Port from GraphDiagnostics
 *
 * @phpstan-type DiagramNode array{id: string, name: string|null, type: string, typeVersion: string, position: object{x: int|float, y: int|float}, ports: list<Port>, labelSnippet: string|null, branches: list<array{id: string, label: string|null}>}
 * @phpstan-type Diagram array{meta: array{name: string, editingMode: string}, nodes: list<DiagramNode>, connections: list<array{id: string, source: string, sourcePort: string, target: string, targetPort: string}>}
 * @phpstan-type InstanceDiagram array{id: string, takenConnections: list<string>, meta: Diagram['meta'], nodes: list<DiagramNode>, connections: Diagram['connections']}
 */
#[Package('framework')]
class ApprovalDiagramReader
{
    public function __construct(private readonly NodeTypeRegistry $types)
    {
    }

    /**
     * @param array<string, ApprovalReleaseEntity> $releases
     * @param array<string, array<string, string>> $takenConnections
     *
     * @return list<InstanceDiagram>
     */
    public function read(array $releases, array $takenConnections): array
    {
        $diagrams = [];
        $drawings = [];
        foreach ($releases as $diagramId => $release) {
            $drawing = $drawings[$release->getId()] ??= $this->drawing($release);
            $diagrams[] = ['id' => $diagramId, 'takenConnections' => array_values($takenConnections[$diagramId] ?? []), ...$drawing];
        }

        return $diagrams;
    }

    /**
     * Expose the published drawing to participants without exposing node configurations or routing rules.
     *
     * @return Diagram
     */
    private function drawing(ApprovalReleaseEntity $release): array
    {
        /** @var GraphPayload $graph */
        $graph = json_decode($release->getGraphJson(), flags: \JSON_THROW_ON_ERROR);
        $catalog = $this->types->all();
        $nodes = [];
        foreach ($graph->nodes as $node) {
            $branches = [];
            if ($node->type === ConditionNodeConfiguration::TYPE && $node->typeVersion === ConditionNodeConfiguration::VERSION) {
                /** @var list<object{id: string, label: string}> $configured */
                $configured = $node->config->branches;
                foreach ($configured as $branch) {
                    $branches[] = ['id' => $branch->id, 'label' => $branch->label];
                }
                $branches[] = ['id' => ConditionNodeConfiguration::FALLBACK, 'label' => null];
            }

            $nodes[] = [
                'id' => $node->id,
                'name' => $node->name ?? null,
                'type' => $node->type,
                'typeVersion' => $node->typeVersion,
                'position' => $node->position,
                'ports' => $node->ports,
                'labelSnippet' => $catalog[$node->type . '@' . $node->typeVersion]->labelSnippet ?? null,
                'branches' => $branches,
            ];
        }

        $connections = [];
        foreach ($graph->connections as $edge) {
            $connections[] = [
                'id' => $edge->id,
                'source' => $edge->source,
                'sourcePort' => $edge->sourcePort,
                'target' => $edge->target,
                'targetPort' => $edge->targetPort,
            ];
        }

        return [
            'meta' => ['name' => $graph->meta->name, 'editingMode' => $graph->meta->editingMode],
            'nodes' => $nodes,
            'connections' => $connections,
        ];
    }
}
