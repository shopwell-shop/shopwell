/** @sw-package framework */
import type ApprovalDesignerService from './approval-designer.service';
import type { ApprovalNodeInsertion } from './approval-designer.service';
import type { ApprovalDesignGraph } from '../service/approval-flow-design.api.service';
import { APPROVAL_NODE_STEP } from './approval-editing.extension';

const COLUMN_OFFSET = 176;

/** @private */
export function findApprovalBranchPlacement(
    document: ApprovalDesignGraph,
    connectionId: string,
    designer: ApprovalDesignerService,
) {
    const incoming = document.connections.find((connection) => connection.id === connectionId);
    if (!incoming) {
        return;
    }

    const review = document.nodes.find((node) => node.id === incoming.target);
    if (review?.type !== 'core:approval') {
        return;
    }

    const entries = document.connections.filter((connection) => connection.target === review.id);
    const exits = document.connections.filter((connection) => connection.source === review.id);
    if (entries.length !== 1 || exits.length !== 1) {
        return;
    }

    const [outgoing] = exits;
    const source = document.nodes.find((node) => node.id === incoming.source);
    const continuation = document.nodes.find((node) => node.id === outgoing.target);
    const nextInput = continuation?.ports.find((port) => port.id === outgoing.targetPort);
    if (!source || !continuation || !nextInput || !designer.canShareBranchInput(continuation, nextInput.id)) {
        return;
    }

    return { incoming, outgoing, source, review, nextInput };
}

/** @private */
export function insertApprovalBranch(
    document: ApprovalDesignGraph,
    insertion: ApprovalNodeInsertion,
    placement: NonNullable<ReturnType<typeof findApprovalBranchPlacement>>,
    outputs: { original: string; added: string },
): ApprovalDesignGraph {
    const { incoming, outgoing, source, review, nextInput } = placement;
    const { node, nextConnectionId } = insertion;
    const { x, y } = review.position;
    const reviewRow = Math.max(y, source.position.y + 2 * APPROVAL_NODE_STEP);
    const shift = reviewRow - y;
    for (const existing of document.nodes) {
        if (existing.id === source.id) {
            continue;
        }
        if (existing.id !== review.id && existing.position.y === y) {
            existing.position.x += existing.position.x < x ? -COLUMN_OFFSET : COLUMN_OFFSET;
        }
        if (existing.position.y >= y) {
            existing.position.y += shift;
        }
    }

    node.position = { x, y: reviewRow - APPROVAL_NODE_STEP };
    review.position = { x: x - COLUMN_OFFSET, y: reviewRow };
    const secondReview = {
        ...review,
        id: Shopwell.Utils.createId(),
        config: { ...review.config, assignees: [{ kind: 'core:users' }] },
        position: { x: x + COLUMN_OFFSET, y: reviewRow },
        extensions: {},
    };
    document.nodes.push(node, secondReview);

    const originalBranch = {
        id: nextConnectionId,
        source: node.id,
        sourcePort: outputs.original,
        target: review.id,
        targetPort: incoming.targetPort,
        condition: { kind: 'always' },
        extensions: {},
    };
    document.connections.push(
        originalBranch,
        { ...originalBranch, id: Shopwell.Utils.createId(), sourcePort: outputs.added, target: secondReview.id },
        { ...outgoing, id: Shopwell.Utils.createId(), source: secondReview.id },
    );
    incoming.target = node.id;
    incoming.targetPort = 'in';
    nextInput.cardinality = 'many';

    return document;
}
