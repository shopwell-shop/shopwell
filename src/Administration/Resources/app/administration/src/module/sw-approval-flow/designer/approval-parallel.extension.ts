/** @sw-package framework */
import type { ApprovalDesignGraph } from '../service/approval-flow-design.api.service';
import type { ApprovalDesignNode } from './approval-editor-session';
import type ApprovalDesignerService from './approval-designer.service';
import type { ApprovalNodeInsertion } from './approval-designer.service';
import { APPROVAL_NODE_STEP } from './approval-editing.extension';

const VERSION = '1.0.0';
const SPLIT_KEY = `core:parallel-split@${VERSION}`;
const JOIN_TYPE = 'core:parallel-join';
const INSERT_COMMAND = 'approval:insert-parallel';
const BRANCH_OFFSET = 176;

function findPlacement(document: ApprovalDesignGraph, connectionId: string) {
    const incoming = document.connections.find((edge) => edge.id === connectionId);
    const source = document.nodes.find((node) => node.id === incoming?.source);
    const review = document.nodes.find((node) => node.id === incoming?.target);

    if (!incoming || !source || review?.type !== 'core:approval') {
        return;
    }

    const entries = document.connections.filter((edge) => edge.target === review.id);
    const exits = document.connections.filter((edge) => edge.source === review.id);
    if (entries.length !== 1 || exits.length !== 1) {
        return;
    }

    return { source, review, incoming, outgoing: exits[0] };
}

function insertParallelApproval(
    document: ApprovalDesignGraph,
    { connectionId, node: split, nextConnectionId }: ApprovalNodeInsertion,
    designer: ApprovalDesignerService,
): ApprovalDesignGraph {
    const placement = findPlacement(document, connectionId);
    if (!placement) {
        return document;
    }

    const { source, review, incoming, outgoing } = placement;
    const { x, y } = review.position;
    const reviewRow = Math.max(y, source.position.y + 2 * APPROVAL_NODE_STEP);
    const shift = reviewRow - y;
    for (const node of document.nodes) {
        if (node.id === source.id) {
            continue;
        }
        if (node.position.y === y && node.id !== review.id) {
            node.position.x += node.position.x < x ? -BRANCH_OFFSET : BRANCH_OFFSET;
        }
        if (node.position.y > y) {
            node.position.y += shift + APPROVAL_NODE_STEP;
        } else if (node.position.y === y) {
            node.position.y += shift;
        }
    }

    const approval = designer.getNode(`${review.type}@${review.typeVersion}`);
    const secondReview = {
        ...review,
        id: Shopwell.Utils.createId(),
        config: approval?.initialConfiguration() ?? {},
        position: { x: x + BRANCH_OFFSET, y: reviewRow },
        extensions: {},
    };
    const join: ApprovalDesignNode = {
        id: Shopwell.Utils.createId(),
        type: JOIN_TYPE,
        typeVersion: VERSION,
        config: {},
        ports: [
            { id: 'in', direction: 'input', channel: 'control', cardinality: 'many' },
            { id: 'out', direction: 'output', channel: 'control', cardinality: 'one' },
        ],
        position: { x, y: reviewRow + APPROVAL_NODE_STEP },
        extensions: {},
    };
    split.config = { joinNodeId: join.id };
    split.position = { x, y: reviewRow - APPROVAL_NODE_STEP };
    review.position = { x: x - BRANCH_OFFSET, y: reviewRow };
    document.nodes.push(split, secondReview, join);

    const left = {
        id: nextConnectionId,
        source: split.id,
        sourcePort: 'left',
        target: review.id,
        targetPort: incoming.targetPort,
        condition: { kind: 'always' },
        extensions: {},
    };
    const arrival = {
        id: Shopwell.Utils.createId(),
        source: review.id,
        sourcePort: outgoing.sourcePort,
        target: join.id,
        targetPort: 'in',
        condition: { kind: 'always' },
        extensions: {},
    };
    document.connections.push(
        left,
        { ...left, id: Shopwell.Utils.createId(), sourcePort: 'right', target: secondReview.id },
        arrival,
        { ...arrival, id: Shopwell.Utils.createId(), source: secondReview.id },
    );
    incoming.target = split.id;
    incoming.targetPort = 'in';
    outgoing.source = join.id;
    outgoing.sourcePort = 'out';

    return document;
}

/** @private */
export function registerApprovalParallelNodes(designer: ApprovalDesignerService): void {
    const settingsComponent = 'sw-approval-flow-node-settings';

    designer.registerNode(SPLIT_KEY, {
        settingsComponent,
        initialConfiguration: () => ({}),
        picker: {
            icon: 'regular-sitemap',
            when: (document, connectionId) => connectionId !== undefined && Boolean(findPlacement(document, connectionId)),
        },
        insertCommand: INSERT_COMMAND,
        view: () => ({ tone: 'brand' }),
    });
    designer.registerNode(`${JOIN_TYPE}@${VERSION}`, {
        settingsComponent,
        initialConfiguration: () => ({}),
        picker: { when: () => false },
        view: (_node, translate) => ({
            summary: translate('sw-approval-flow.designer.waitForAllBranches'),
            tone: 'neutral',
        }),
    });

    designer.registerExtension({
        name: 'approval:parallel',
        setup({ commands }) {
            commands.register({
                name: INSERT_COMMAND,
                canExecute: ({ document }, payload) => {
                    const insertion = payload as ApprovalNodeInsertion;

                    return Boolean(findPlacement(document, insertion.connectionId));
                },
                execute: (document, payload) => insertParallelApproval(document, payload as ApprovalNodeInsertion, designer),
            });
        },
    });
}
