/** @sw-package framework */
import type { CanvasEditorState, CanvasExtensionContext } from 'src/core/canvas-editor/canvas-extension.types';
import type ApprovalDesignerService from './approval-designer.service';
import type { ApprovalDesignGraph } from '../approval-flow-design.types';
import { APPROVAL_NODE_STEP } from './approval-editing.extension';
import { connectionTargets, type ApprovalDestination } from './approval-connection-targets';
import type { ApprovalDesignConnection, ApprovalDesignNode } from './approval-editor-session';

/** @private */
export const RECONNECT = 'approval:reconnect';
const CHANGE_DESTINATION = 'approval:change-destination';
type Reconnect = ApprovalDestination & { connectionId: string };

// An occupied single input may be widened only for alternative outputs of the same decision.
function exclusiveSiblingInputs(
    graph: ApprovalDesignGraph,
    edge: ApprovalDesignConnection,
    designer: ApprovalDesignerService,
) {
    const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
    const incoming = new Map<string, ApprovalDesignConnection[]>();
    for (const connection of graph.connections) {
        if (connection.id !== edge.id) {
            const entries = incoming.get(connection.target) ?? [];
            entries.push(connection);
            incoming.set(connection.target, entries);
        }
    }

    function decisionsBefore(connection: ApprovalDesignConnection) {
        const decisions = new Map<string, string>();
        const visited = new Set<string>();
        let current: ApprovalDesignConnection | undefined = connection;
        while (current && !visited.has(current.source)) {
            const node = nodes.get(current.source);
            if (!node) {
                break;
            }
            visited.add(node.id);
            if (designer.getNode(`${node.type}@${node.typeVersion}`)?.exclusiveOutputs) {
                decisions.set(node.id, current.sourcePort);
            }
            const entries: ApprovalDesignConnection[] = incoming.get(node.id) ?? [];
            current = entries.length === 1 ? entries[0] : undefined;
        }
        return decisions;
    }

    const source = decisionsBefore(edge);
    if (!source.size) {
        return [];
    }
    return graph.connections.filter((other) => {
        if (other.id === edge.id) {
            return false;
        }
        for (const [owner, port] of decisionsBefore(other)) {
            if (source.has(owner) && source.get(owner) !== port) {
                return true;
            }
        }
        return false;
    });
}

/** Keep a newly shared step below its predecessors in the vertical designer. */
function placeDestination(graph: ApprovalDesignGraph, source: ApprovalDesignNode, target: ApprovalDesignNode): void {
    if (graph.meta.editingMode !== 'oa' || target.position.y >= source.position.y + APPROVAL_NODE_STEP) {
        return;
    }

    const outgoing = new Map<string, string[]>();
    for (const edge of graph.connections) {
        const exits = outgoing.get(edge.source) ?? [];
        exits.push(edge.target);
        outgoing.set(edge.source, exits);
    }
    const downstream = new Set([target.id]);
    for (const id of downstream) {
        for (const next of outgoing.get(id) ?? []) {
            downstream.add(next);
        }
    }

    const distance = source.position.y + APPROVAL_NODE_STEP - target.position.y;
    for (const node of graph.nodes) {
        if (downstream.has(node.id) || node.position.y > source.position.y) {
            node.position.y += distance;
        }
    }
}

/** @private */
export function reconnectTargets(
    graph: ApprovalDesignGraph,
    edge: ApprovalDesignConnection,
    designer: ApprovalDesignerService,
) {
    const shareable = exclusiveSiblingInputs(graph, edge, designer);
    return connectionTargets(graph, edge, designer, { replace: edge, shareable }).filter(
        ({ target, targetPort }) => edge.target !== target || edge.targetPort !== targetPort,
    );
}

function registerDestinationPicker(
    { commands, ui }: CanvasExtensionContext<ApprovalDesignGraph>,
    designer: ApprovalDesignerService,
): void {
    function canChange({ document, canEdit }: CanvasEditorState<ApprovalDesignGraph>, connectionId: unknown): boolean {
        if (!canEdit) {
            return false;
        }
        const edge = document.connections.find(({ id }) => id === connectionId);
        return !!edge && reconnectTargets(document, edge, designer).length > 0;
    }

    ui.registerComponent({
        name: CHANGE_DESTINATION,
        position: 'dialog',
        component: 'sw-approval-flow-destination-modal',
        when: ({ canEdit }) => canEdit,
    });
    ui.registerAction({
        name: CHANGE_DESTINATION,
        position: 'edge-menu',
        command: CHANGE_DESTINATION,
        labelKey: 'sw-approval-flow.designer.changeDestination',
        icon: 'regular-turn-right',
        order: 10,
        payload: (_state, { connectionId }) => connectionId,
        when: (state, { connectionId }) => canChange(state, connectionId),
    });
    commands.register({
        name: CHANGE_DESTINATION,
        mutatesDocument: false,
        canExecute: canChange,
        execute(document, connectionId, context) {
            context.ui.openDialog(CHANGE_DESTINATION, { connectionId });
            return document;
        },
    });
}

/** @private */
export function registerApprovalReconnect(designer: ApprovalDesignerService): void {
    designer.registerExtension({
        name: RECONNECT,
        setup(context) {
            registerDestinationPicker(context, designer);
            context.commands.register({
                name: RECONNECT,
                canExecute: ({ document }, payload) => {
                    const edit = payload as Reconnect;
                    const edge = document.connections.find(({ id }) => id === edit.connectionId);
                    return (
                        !!edge &&
                        reconnectTargets(document, edge, designer).some(
                            ({ target, targetPort }) => target === edit.target && targetPort === edit.targetPort,
                        )
                    );
                },
                execute(document, payload) {
                    const edit = payload as Reconnect;
                    const edge = document.connections.find(({ id }) => id === edit.connectionId);
                    const source = document.nodes.find(({ id }) => id === edge?.source);
                    const target = document.nodes.find(({ id }) => id === edit.target);
                    const input = target?.ports.find(({ id }) => id === edit.targetPort);
                    if (edge && source && target && input) {
                        if (
                            document.connections.some(
                                (other) =>
                                    other.id !== edge.id && other.target === target.id && other.targetPort === input.id,
                            )
                        ) {
                            input.cardinality = 'many';
                        }
                        edge.target = target.id;
                        edge.targetPort = input.id;
                        placeDestination(document, source, target);
                    }
                    return document;
                },
            });
        },
    });
}
