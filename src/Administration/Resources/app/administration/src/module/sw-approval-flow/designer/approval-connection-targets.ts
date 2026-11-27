/** @sw-package framework */
import type { ApprovalDesignGraph } from '../service/approval-flow-design.api.service';
import type ApprovalDesignerService from './approval-designer.service';
import type { ApprovalNodeView } from './approval-designer.service';
import type { ApprovalDesignConnection } from './approval-editor-session';
import { canConnect } from './approval-editor-session';

/** @private */
export type ApprovalDestination = Pick<ApprovalDesignConnection, 'target' | 'targetPort'>;
type Output = Pick<ApprovalDesignConnection, 'source' | 'sourcePort'>;

/** @private */
export function connectionTargets(
    graph: ApprovalDesignGraph,
    output: Output,
    designer: ApprovalDesignerService,
    options: { replace?: ApprovalDesignConnection; shareable: ApprovalDestination[] },
): ApprovalDestination[] {
    const { replace, shareable } = options;
    const connections = replace ? graph.connections.filter((edge) => edge.id !== replace.id) : graph.connections;
    const nodes = graph.nodes.map((node) => {
        if (!replace && node.id === output.source) {
            return { ...node, ports: [...node.ports, branchOutput(output.sourcePort)] };
        }
        const ports = node.ports.map((port) => {
            const shared = shareable.some(({ target, targetPort }) => target === node.id && targetPort === port.id);
            return shared && designer.canShareBranchInput(node, port.id) ? { ...port, cardinality: 'many' as const } : port;
        });
        return { ...node, ports };
    });
    const prospective = { ...graph, connections, nodes };
    const scopes = graph.nodes.flatMap((owner) => {
        const resolve = designer.getNode(`${owner.type}@${owner.typeVersion}`)?.branchScope;
        const scope = resolve?.(graph, owner.id);
        return scope && resolve ? [{ ...scope, owner: owner.id, resolve }] : [];
    });

    const targets: ApprovalDestination[] = [];
    for (const node of nodes) {
        const inScope = scopes.every(({ owner, joinId, lanes }) => {
            const splitOutput = replace && owner === output.source;
            const lane = lanes.find((members) => members.has(splitOutput ? replace.target : output.source));
            if (node.id === joinId) {
                return !!lane || !!splitOutput;
            }
            return (!splitOutput || !!lane) && lanes.find((members) => members.has(node.id)) === lane;
        });
        if (!inScope) {
            continue;
        }
        for (const port of node.ports) {
            const destination = { target: node.id, targetPort: port.id };
            if (port.direction !== 'input' || !canConnect(prospective, { ...output, ...destination })) {
                continue;
            }
            if (replace && scopes.length) {
                // Removing the original entry can also break the region left behind.
                const changed = { ...graph, connections: [...connections, { ...replace, ...destination }] };
                if (!scopes.every(({ resolve, owner }) => resolve(changed, owner))) {
                    continue;
                }
            }
            targets.push(destination);
        }
    }
    return targets;
}

/** @private */
export function branchOutput(id: string): ApprovalDesignGraph['nodes'][number]['ports'][number] {
    return { id, direction: 'output', channel: 'control', cardinality: 'one' };
}

/** @private */
export function destinationOptions(
    graph: ApprovalDesignGraph,
    destinations: ApprovalDestination[],
    views: Record<string, ApprovalNodeView>,
    source: string,
) {
    const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
    const options = destinations.flatMap((endpoint) => {
        const node = nodes.get(endpoint.target);
        if (!node) {
            return [];
        }
        const view = views[node.id];
        const branch = graph.connections.find((edge) => edge.source === source && edge.target === node.id);
        const label = [view?.title ?? node.type, branch && views[source]?.outputLabels?.[branch.sourcePort], view?.summary];
        if (node.ports.filter((port) => port.direction === 'input').length > 1) {
            label.push(endpoint.targetPort);
        }
        return {
            ...endpoint,
            value: JSON.stringify([node.id, endpoint.targetPort]),
            label: label.filter(Boolean).join(' · '),
        };
    });
    return options.map((option) =>
        options.some((other) => other !== option && other.label === option.label)
            ? { ...option, label: `${option.label} · ${option.target}` }
            : option,
    );
}
