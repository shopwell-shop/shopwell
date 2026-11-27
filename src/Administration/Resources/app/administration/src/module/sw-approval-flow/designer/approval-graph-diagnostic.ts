/** @sw-package framework */
import type { ApprovalNodeView } from './approval-designer.service';
import type { ApprovalDesignGraph, ApprovalGraphDiagnostic } from '../service/approval-flow-design.api.service';

/** @private */
export function graphDiagnosticTarget(graph: ApprovalDesignGraph | null, path: string) {
    const match = /^\/(nodes|connections)\/(\d+)(?:\/|$)/.exec(path);
    if (!graph || !match) {
        return;
    }

    const index = Number(match[2]);
    if (match[1] === 'nodes') {
        const node = graph.nodes[index];

        return node && { kind: 'node' as const, id: node.id, configPath: path.match(/^\/nodes\/\d+\/config(\/.*)$/)?.[1] };
    }

    const connection = graph.connections[index];

    return connection && { kind: 'connection' as const, id: connection.id };
}

/** @private */
export function configurationDiagnostics(
    graph: ApprovalDesignGraph | null,
    views: Record<string, ApprovalNodeView>,
): ApprovalGraphDiagnostic[] {
    return (
        graph?.nodes.flatMap((node, index) =>
            (views[node.id]?.configurationIssues ?? []).map(({ path, message }) => ({
                category: 'draft' as const,
                code: 'node_configuration_issue',
                path: `/nodes/${index}/config${path}`,
                message,
            })),
        ) ?? []
    );
}
