/** @sw-package framework */
import type { ApprovalDesignGraph } from '../approval-flow-design.types';
import type ApprovalDesignerService from './approval-designer.service';
import { insertApprovalNode } from './approval-editing.extension';

const DUPLICATE_NODE = 'approval:duplicate-node';

function duplicationTarget(document: ApprovalDesignGraph, id: unknown, designer: ApprovalDesignerService) {
    const node = document.nodes.find((item) => item.id === id);
    if (!node) {
        return;
    }

    const presentation = designer.getNode(`${node.type}@${node.typeVersion}`);
    if (!presentation?.duplicable || node.ports.length !== 2) {
        return;
    }

    const input = node.ports.find((port) => port.direction === 'input');
    const output = node.ports.find((port) => port.direction === 'output');
    const outgoing = document.connections.filter((edge) => edge.source === node.id);
    const [edge] = outgoing;
    if (!input || outgoing.length !== 1 || edge.sourcePort !== output?.id) {
        return;
    }

    if (
        !document.nodes.some((item) => item.id === edge.target) ||
        presentation.picker?.when?.(document, edge.id) === false
    ) {
        return;
    }

    return { node, edge };
}

/** @private */
export function registerNodeDuplication(designer: ApprovalDesignerService): void {
    designer.registerExtension({
        name: DUPLICATE_NODE,
        setup({ commands, events, selection, ui }) {
            let duplicatedNodeId: string | undefined;

            ui.registerAction({
                name: DUPLICATE_NODE,
                position: 'node-menu',
                labelKey: 'sw-approval-flow.designer.duplicateNode',
                icon: 'regular-duplicate',
                order: 50,
                command: DUPLICATE_NODE,
                payload: (_state, { nodeId }) => nodeId,
                when: ({ document, canEdit }, { nodeId }) => canEdit && !!duplicationTarget(document, nodeId, designer),
            });
            commands.register({
                name: DUPLICATE_NODE,
                canExecute: ({ document }, id) => !!duplicationTarget(document, id, designer),
                execute(document, id) {
                    const target = duplicationTarget(document, id, designer);
                    if (!target) {
                        return document;
                    }

                    const copy = structuredClone(target.node);
                    copy.id = Shopwell.Utils.createId();
                    insertApprovalNode(document, {
                        node: copy,
                        connectionId: target.edge.id,
                        nextConnectionId: Shopwell.Utils.createId(),
                    });
                    const layout = document.layout.nodes.find((item) => item.nodeId === target.node.id);
                    if (layout) {
                        document.layout.nodes.push({ ...layout, nodeId: copy.id });
                    }
                    duplicatedNodeId = copy.id;

                    return document;
                },
            });
            // Selection resolves against the committed graph.
            events.subscribe('command.executed', ({ name }) => {
                if (name === DUPLICATE_NODE && duplicatedNodeId) {
                    selection.selectNode(duplicatedNodeId);
                    duplicatedNodeId = undefined;
                }
            });
        },
    });
}
