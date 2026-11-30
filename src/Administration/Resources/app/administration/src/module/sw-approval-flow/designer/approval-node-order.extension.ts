/** @sw-package framework */
import type { ApprovalDesignGraph } from '../approval-flow-design.types';
import type ApprovalDesignerService from './approval-designer.service';

type Direction = 'up' | 'down';

function serialStep(graph: ApprovalDesignGraph, id: unknown, designer: ApprovalDesignerService) {
    const node = graph.nodes.find((item) => item.id === id);
    const presentation = node && designer.getNode(`${node.type}@${node.typeVersion}`);
    if (!node || !presentation?.reorderable || node.ports.length !== 2) {
        return;
    }

    const incoming = graph.connections.filter((edge) => edge.target === id);
    const outgoing = graph.connections.filter((edge) => edge.source === id);
    if (incoming.length !== 1 || outgoing.length !== 1) {
        return;
    }

    const [entry] = incoming;
    const [exit] = outgoing;
    if (
        !node.ports.some((port) => port.direction === 'input' && port.id === entry.targetPort) ||
        !node.ports.some((port) => port.direction === 'output' && port.id === exit.sourcePort)
    ) {
        return;
    }

    // Moving an outgoing rule or extension to another source could change how it runs.
    if (exit.condition.kind !== 'always' || Object.keys(exit.extensions).length > 0) {
        return;
    }

    return { node, entry, exit, inputPort: entry.targetPort, outputPort: exit.sourcePort, picker: presentation.picker };
}

function adjacentSteps(graph: ApprovalDesignGraph, id: unknown, direction: Direction, designer: ApprovalDesignerService) {
    const step = serialStep(graph, id, designer);
    if (!step) {
        return;
    }

    const neighborId = direction === 'up' ? step.entry.source : step.exit.target;
    const neighbor = serialStep(graph, neighborId, designer);
    if (!neighbor) {
        return;
    }

    const [first, second] = direction === 'up' ? [neighbor, step] : [step, neighbor];
    if (
        new Set([
            first.entry.source,
            first.node.id,
            second.node.id,
            second.exit.target,
        ]).size !== 4
    ) {
        return;
    }
    if (second.picker?.when?.(graph, first.entry.id) === false || first.picker?.when?.(graph, second.exit.id) === false) {
        return;
    }

    return { first, second };
}

/** @private */
export function registerNodeOrder(designer: ApprovalDesignerService): void {
    designer.registerExtension({
        name: 'approval:node-order',
        setup({ commands, ui }) {
            function register(direction: Direction, labelKey: string, icon: string, order: number): void {
                const name = `approval:move-node-${direction}`;
                ui.registerAction({
                    name,
                    position: 'node-menu',
                    command: name,
                    labelKey,
                    icon,
                    order,
                    payload: (_state, { nodeId }) => nodeId,
                    when: ({ document, canEdit }, { nodeId }) =>
                        canEdit && !!adjacentSteps(document, nodeId, direction, designer),
                });
                commands.register({
                    name,
                    canExecute: ({ document }, id) => !!adjacentSteps(document, id, direction, designer),
                    execute(document, id) {
                        const pair = adjacentSteps(document, id, direction, designer);
                        if (!pair) {
                            return document;
                        }

                        const { first, second } = pair;
                        first.entry.target = second.node.id;
                        first.entry.targetPort = second.inputPort;
                        first.exit.source = second.node.id;
                        first.exit.sourcePort = second.outputPort;
                        first.exit.target = first.node.id;
                        first.exit.targetPort = first.inputPort;
                        second.exit.source = first.node.id;
                        second.exit.sourcePort = first.outputPort;
                        [first.node.position, second.node.position] = [second.node.position, first.node.position];

                        return document;
                    },
                });
            }

            register('up', 'sw-approval-flow.designer.moveNodeUp', 'regular-chevron-up-s', 30);
            register('down', 'sw-approval-flow.designer.moveNodeDown', 'regular-chevron-down-s', 40);
        },
    });
}
