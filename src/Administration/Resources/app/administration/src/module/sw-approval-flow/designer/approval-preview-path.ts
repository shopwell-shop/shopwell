/** @sw-package framework */
import type { ApprovalDesignGraph, ApprovalRoutePreview } from '../service/approval-flow-design.api.service';

/** Output selected at each step with a single outgoing route. @private */
export function previewOutputs(
    graph: ApprovalDesignGraph | null,
    preview: ApprovalRoutePreview | null,
): Map<string, string> {
    const outputs = new Map<string, string>();
    if (!graph || !preview) {
        return outputs;
    }

    const ports = new Map(graph.connections.map((edge) => [edge.id, edge.sourcePort]));
    for (const step of preview.steps) {
        if (step.connectionIds?.length === 1) {
            const port = ports.get(step.connectionIds[0]);
            if (port !== undefined) {
                outputs.set(step.nodeId, port);
            }
        }
    }
    return outputs;
}
