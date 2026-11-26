/** @sw-package framework */
import type { ApprovalDesignGraph } from '../service/approval-flow-design.api.service';

/** @private */
export function graphDiagnosticTarget(graph: ApprovalDesignGraph | null, path: string) {
    const match = /^\/(nodes|connections)\/(\d+)(?:\/|$)/.exec(path);
    if (!graph || !match) {
        return;
    }

    const index = Number(match[2]);
    if (match[1] === 'nodes') {
        const node = graph.nodes[index];

        return node && { kind: 'node' as const, id: node.id };
    }

    const connection = graph.connections[index];

    return connection && { kind: 'connection' as const, id: connection.id };
}
