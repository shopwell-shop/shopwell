/** @sw-package framework */
import type { ApprovalDesignGraph, ApprovalNodeDescriptor } from '../service/approval-flow-design.api.service';
import type { ApprovalDesignConnection, ApprovalDesignNode } from './approval-editor-session';

type Destination = Pick<ApprovalDesignConnection, 'target' | 'targetPort'>;

function connectedOutputs(node: ApprovalDesignNode, edges: ApprovalDesignConnection[]) {
    const outputs = node.ports.filter((port) => port.direction === 'output');
    const connected = new Set(edges.map((edge) => edge.sourcePort));
    return outputs.length === edges.length && outputs.every((port) => connected.has(port.id)) ? edges : [];
}

function routingBehavior({ allowedEffects }: ApprovalNodeDescriptor) {
    if (allowedEffects.length === 1 && allowedEffects[0] === 'complete') {
        return 'terminal';
    }
    if (allowedEffects.length && allowedEffects.every((effect) => effect === 'advance' || effect === 'requestApproval')) {
        return 'follow';
    }
    return 'boundary';
}

function reachableBranches(graph: ApprovalDesignGraph, conditionId: string, nodeTypes: readonly ApprovalNodeDescriptor[]) {
    const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
    const behaviors = new Map(nodeTypes.map((type) => [type.key, routingBehavior(type)]));
    const boundaries = new Set<string>();
    const outgoing = new Map<string, ApprovalDesignConnection[]>();
    for (const edge of graph.connections) {
        const exits = outgoing.get(edge.source) ?? [];
        exits.push(edge);
        outgoing.set(edge.source, exits);
    }

    const exits = new Map<string, ApprovalDesignConnection[]>();
    const incoming = new Map<string, ApprovalDesignConnection[]>();
    const reachable = new Set([conditionId]);
    for (const id of reachable) {
        const node = nodes.get(id);
        const behavior = node && behaviors.get(`${node.type}@${node.typeVersion}`);
        if (behavior === 'terminal') {
            continue;
        }
        if (!node || behavior !== 'follow') {
            boundaries.add(id);
            continue;
        }
        const edges = connectedOutputs(node, outgoing.get(id) ?? []);
        exits.set(id, edges);
        for (const edge of edges) {
            const entries = incoming.get(edge.target) ?? [];
            entries.push(edge);
            incoming.set(edge.target, entries);
            reachable.add(edge.target);
        }
    }
    return { exits, incoming, boundaries };
}

/** Find the first input that every complete branch must enter, stopping at execution boundaries. @private */
export function commonBranchContinuation(
    graph: ApprovalDesignGraph,
    conditionId: string,
    nodeTypes: readonly ApprovalNodeDescriptor[],
): Destination | undefined {
    const { exits, incoming, boundaries } = reachableBranches(graph, conditionId, nodeTypes);
    if (incoming.has(conditionId)) {
        return;
    }

    // Sweep in topological order. A node is shared only when all outstanding paths enter it.
    const ready = [conditionId];
    const remaining = new Map([...incoming].map(([id, entries]) => [id, entries.length]));
    let outstanding = 0;
    for (let index = 0; index < ready.length; index += 1) {
        const id = ready[index];
        const entries = incoming.get(id) ?? [];
        if (entries.length && entries.length === outstanding) {
            const { target, targetPort } = entries[0];
            return !boundaries.has(id) && entries.every((edge) => edge.targetPort === targetPort)
                ? { target, targetPort }
                : undefined;
        }

        const next = exits.get(id);
        if (!next?.length) {
            return;
        }
        outstanding += next.length - entries.length;
        for (const edge of next) {
            const count = (remaining.get(edge.target) ?? 0) - 1;
            remaining.set(edge.target, count);
            if (count === 0) {
                ready.push(edge.target);
            }
        }
    }
}
