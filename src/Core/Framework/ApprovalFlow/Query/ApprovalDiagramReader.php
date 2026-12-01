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
 * @phpstan-type PublishedNodeType object{type: string, version: string, ports: list<object{id: string, direction: string}>, outputPortsFrom?: string}
 * @phpstan-type Branch array{id: string, label: string|null}
 * @phpstan-type DiagramNode array{id: string, name: string|null, type: string, typeVersion: string, position: object{x: int|float, y: int|float}, ports: list<Port>, labelSnippet: string|null, branches: list<Branch>}
 * @phpstan-type Diagram array{meta: array{name: string, editingMode: string}, nodes: list<DiagramNode>, connections: list<array{id: string, source: string, sourcePort: string, target: string, targetPort: string}>}
 * @phpstan-type InstanceDiagram array{id: string, draftRevision: int, takenConnections: list<string>, meta: Diagram['meta'], nodes: list<DiagramNode>, connections: Diagram['connections']}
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
            $diagrams[] = [
                'id' => $diagramId,
                'draftRevision' => $release->getDraftRevision(),
                'takenConnections' => array_values($takenConnections[$diagramId] ?? []),
                ...$drawing,
            ];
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
        /** @var object{nodeTypes: list<PublishedNodeType>} $contract */
        $contract = json_decode($release->getContractJson(), flags: \JSON_THROW_ON_ERROR);
        $types = [];
        foreach ($contract->nodeTypes as $type) {
            $types[$type->type . '@' . $type->version] = $type;
        }

        $catalog = $this->types->all();
        $nodes = [];
        foreach ($graph->nodes as $node) {
            $identity = $node->type . '@' . $node->typeVersion;
            $nodes[] = [
                'id' => $node->id,
                'name' => $node->name ?? null,
                'type' => $node->type,
                'typeVersion' => $node->typeVersion,
                'position' => $node->position,
                'ports' => $node->ports,
                'labelSnippet' => $catalog[$identity]->labelSnippet ?? null,
                'branches' => $this->branches($types[$identity], $node->config),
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

    /**
     * @param PublishedNodeType $type
     *
     * @return list<Branch>
     */
    private function branches(object $type, \stdClass $config): array
    {
        if (!isset($type->outputPortsFrom)) {
            return [];
        }

        /** @var list<object{id: string, label?: mixed}> $outputs */
        $outputs = $config->{$type->outputPortsFrom} ?? [];
        $branches = [];
        foreach ($outputs as $output) {
            $branches[] = ['id' => $output->id, 'label' => \is_string($output->label ?? null) ? $output->label : ''];
        }
        foreach ($type->ports as $port) {
            if ($port->direction === 'output') {
                $branches[] = ['id' => $port->id, 'label' => $port->id === ConditionNodeConfiguration::FALLBACK ? null : ''];
            }
        }

        return $branches;
    }
}
