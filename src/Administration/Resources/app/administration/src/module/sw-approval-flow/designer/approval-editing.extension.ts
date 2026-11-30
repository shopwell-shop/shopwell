/** @sw-package framework */
import type { CanvasExtension, CanvasUiAction } from 'src/core/canvas-editor/canvas-extension.types';
import type { ApprovalNodeInsertion } from './approval-designer.service';
import { configuredNodePorts } from './approval-node-ports';
import type { ApprovalDesignGraph, ApprovalNodeDescriptor } from '../approval-flow-design.types';
import { canConnect } from './approval-editor-session';
import type { ApprovalDesignConnection, ApprovalDesignNode } from './approval-editor-session';

/** @private */
export const APPROVAL_NODE_STEP = 152;

/** @private */
export interface ApprovalEditPayloads {
    'approval:add-node': ApprovalDesignNode;
    'approval:insert-node': ApprovalNodeInsertion;
    'approval:move-node': { id: string; position: ApprovalDesignNode['position'] };
    'approval:connect': ApprovalDesignConnection;
    'approval:remove-node': string;
    'approval:remove-connection': string;
    'approval:set-configuration': { id: string; config: ApprovalDesignNode['config'] };
    'approval:set-business': { type: string; formSchemaId: string };
    'approval:set-name': string;
}

/** @private */
export type ApprovalEditCommand = keyof ApprovalEditPayloads;

/** @private */
export function insertApprovalNode(
    document: ApprovalDesignGraph,
    { connectionId, node, nextConnectionId }: ApprovalEditPayloads['approval:insert-node'],
): ApprovalDesignConnection | undefined {
    const connection = document.connections.find((item) => item.id === connectionId);
    const source = document.nodes.find((item) => item.id === connection?.source);
    const target = document.nodes.find((item) => item.id === connection?.target);
    const input = node.ports.find((port) => port.direction === 'input');
    const output = node.ports.find((port) => port.direction === 'output');

    if (!connection || !source || !target || !input || !output) {
        return;
    }

    const sourcePosition = source.position;
    const targetPosition = target.position;
    const gap = targetPosition.y - sourcePosition.y;

    if (document.meta.editingMode === 'oa' && gap > 0) {
        const nextRow = sourcePosition.y + APPROVAL_NODE_STEP;
        const shift = Math.max(0, nextRow + APPROVAL_NODE_STEP - targetPosition.y);
        node.position = { x: sourcePosition.x, y: nextRow };

        for (const item of document.nodes) {
            if (item.position.y >= targetPosition.y) {
                item.position = { x: item.position.x, y: item.position.y + shift };
            }
        }
    } else {
        node.position = {
            x: (sourcePosition.x + targetPosition.x) / 2,
            y: (sourcePosition.y + targetPosition.y) / 2,
        };
    }

    document.nodes.push(node);
    const next: ApprovalDesignConnection = {
        id: nextConnectionId,
        source: node.id,
        sourcePort: output.id,
        target: connection.target,
        targetPort: connection.targetPort,
        condition: { kind: 'always' },
        extensions: {},
    };
    document.connections.push(next);
    connection.target = node.id;
    connection.targetPort = input.id;

    return next;
}

function setConfiguration(
    document: ApprovalDesignGraph,
    { id, config }: ApprovalEditPayloads['approval:set-configuration'],
    descriptors: ReadonlyMap<string, ApprovalNodeDescriptor>,
): void {
    const node = document.nodes.find((item) => item.id === id);
    if (!node) {
        return;
    }

    const descriptor = descriptors.get(`${node.type}@${node.typeVersion}`);
    if (descriptor?.outputPortsFrom) {
        const fixed = node.ports.filter((port) => Object.hasOwn(descriptor.ports, port.id));
        node.ports = configuredNodePorts(descriptor, config, fixed);
        const ports = new Set(node.ports.map((port) => port.id));
        document.connections = document.connections.filter((edge) => edge.source !== id || ports.has(edge.sourcePort));
    }
    node.config = config;
}

function removeNode(document: ApprovalDesignGraph, id: string): void {
    const incoming = document.connections.filter((edge) => edge.target === id);
    const outgoing = document.connections.filter((edge) => edge.source === id);

    document.nodes = document.nodes.filter((item) => item.id !== id);
    document.connections = document.connections.filter((edge) => edge.source !== id && edge.target !== id);
    document.layout.nodes = document.layout.nodes.filter((item) => item.nodeId !== id);

    if (document.meta.editingMode !== 'oa' || incoming.length !== 1 || outgoing.length !== 1) {
        return;
    }

    const [next] = outgoing;
    if (next.condition.kind !== 'always' || Object.keys(next.extensions).length > 0) {
        return;
    }

    const replacement = { ...incoming[0], target: next.target, targetPort: next.targetPort };
    if (canConnect(document, replacement)) {
        document.connections.push(replacement);
    }
}

const removeConnectionAction: CanvasUiAction<ApprovalDesignGraph> = {
    name: 'approval:remove-connection',
    position: 'edge-menu',
    labelKey: 'sw-approval-flow.designer.removeConnection',
    icon: 'regular-trash',
    order: 100,
    command: 'approval:remove-connection',
    payload: (_state, { connectionId }) => connectionId,
    when: ({ canEdit }, { connectionId }) => canEdit && !!connectionId,
};

/** @private */
export const APPROVAL_EDITING = 'approval:editing';

/** @private */
export function createApprovalEditing(
    canRemoveNode: (node: ApprovalDesignNode) => boolean,
    descriptors: ReadonlyMap<string, ApprovalNodeDescriptor>,
): CanvasExtension<ApprovalDesignGraph> {
    return {
        name: APPROVAL_EDITING,
        setup({ commands, ui }) {
            function register<K extends ApprovalEditCommand>(
                name: K,
                edit: (document: ApprovalDesignGraph, payload: ApprovalEditPayloads[K]) => void,
            ): void {
                commands.register({
                    name,
                    execute(document, payload) {
                        edit(document, payload as ApprovalEditPayloads[K]);

                        return document;
                    },
                });
            }

            register('approval:add-node', (document, node) => {
                document.nodes.push(node);
            });

            register('approval:insert-node', insertApprovalNode);

            register('approval:move-node', (document, { id, position }) => {
                const node = document.nodes.find((item) => item.id === id);
                if (node) {
                    node.position = position;
                }
            });

            register('approval:connect', (document, connection) => {
                if (canConnect(document, connection)) {
                    document.connections.push(connection);
                }
            });

            const canRemove = (document: ApprovalDesignGraph, id: unknown) =>
                document.nodes.some(
                    (node) =>
                        node.id === id && node.type !== 'core:start' && node.type !== 'core:end' && canRemoveNode(node),
                );
            commands.register({
                name: 'approval:remove-node',
                canExecute: ({ document }, id) => canRemove(document, id),
                execute(document, id) {
                    removeNode(document, id as string);

                    return document;
                },
            });
            ui.registerAction({
                name: 'approval:remove-node',
                position: 'node-menu',
                labelKey: 'sw-approval-flow.designer.removeNode',
                icon: 'regular-trash',
                order: 100,
                command: 'approval:remove-node',
                payload: (_state, { nodeId }) => nodeId,
                when: ({ document, canEdit }, { nodeId }) => canEdit && canRemove(document, nodeId),
            });

            register('approval:remove-connection', (document, id) => {
                document.connections = document.connections.filter((item) => item.id !== id);
            });

            ui.registerAction(removeConnectionAction);

            register('approval:set-configuration', (document, payload) => setConfiguration(document, payload, descriptors));

            register('approval:set-business', (document, { type, formSchemaId }) => {
                const start = document.nodes.find((node) => node.type === 'core:start');
                if (start) {
                    start.config.businessType = type;
                    document.meta.formSchemaRef = formSchemaId;
                }
            });

            register('approval:set-name', (document, name) => {
                document.meta.name = name;
            });
        },
    };
}
