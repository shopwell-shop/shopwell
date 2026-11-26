/** @sw-package framework */
import type { ApprovalNodeInsertion } from 'src/module/sw-approval-flow/designer/approval-designer.service';
import type { ApprovalDesignGraph } from 'src/module/sw-approval-flow/service/approval-flow-design.api.service';
import { fromMinorUnits } from '../service/payment-transfer.api.service';

const BUSINESS_TYPE = 'payment:transfer';
const NODE_KEY = 'payment:transfer-amount@1.0.0';
const INSERT_COMMAND = 'payment:insert-transfer-amount';
const BELOW = 'below';
const AT_OR_ABOVE = 'atOrAbove';
const ROW_STEP = 152;
const COLUMN_OFFSET = 176;
const SNIPPET = 'sw-finance.transfer.approvalAmount';

function findPlacement(document: ApprovalDesignGraph, connectionId: string) {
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
    if (!source || !nextInput) {
        return;
    }

    return { incoming, outgoing, source, review, nextInput };
}

function isTransfer(document: ApprovalDesignGraph): boolean {
    return document.nodes.some((node) => node.type === 'core:start' && node.config.businessType === BUSINESS_TYPE);
}

function insertAmountBranch(document: ApprovalDesignGraph, insertion: ApprovalNodeInsertion): ApprovalDesignGraph {
    const placement = findPlacement(document, insertion.connectionId);
    if (!placement) {
        return document;
    }

    const { incoming, outgoing, source, review, nextInput } = placement;
    const { node, nextConnectionId } = insertion;
    const { x, y } = review.position;
    const reviewRow = Math.max(y, source.position.y + 2 * ROW_STEP);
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

    node.position = { x, y: reviewRow - ROW_STEP };
    review.position = { x: x - COLUMN_OFFSET, y: reviewRow };
    const managerReview = {
        ...review,
        id: Shopwell.Utils.createId(),
        config: { ...review.config, assignees: [{ kind: 'core:users' }] },
        position: { x: x + COLUMN_OFFSET, y: reviewRow },
        extensions: {},
    };
    document.nodes.push(node, managerReview);

    const lowerBranch = {
        id: nextConnectionId,
        source: node.id,
        sourcePort: BELOW,
        target: review.id,
        targetPort: incoming.targetPort,
        condition: { kind: 'always' },
        extensions: {},
    };
    document.connections.push(
        lowerBranch,
        { ...lowerBranch, id: Shopwell.Utils.createId(), sourcePort: AT_OR_ABOVE, target: managerReview.id },
        { ...outgoing, id: Shopwell.Utils.createId(), source: managerReview.id },
    );
    incoming.target = node.id;
    incoming.targetPort = 'in';
    nextInput.cardinality = 'many';

    return document;
}

/** @private */
export function registerPaymentTransferAmountApproval(designer: ServiceContainer['approvalDesignerService']): void {
    designer.registerNode(NODE_KEY, {
        settingsComponent: 'sw-finance-transfer-amount-settings',
        picker: {
            icon: 'regular-sitemap',
            groupSnippet: `${SNIPPET}.group`,
            when: (document, connectionId) =>
                isTransfer(document) && (connectionId === undefined || Boolean(findPlacement(document, connectionId))),
        },
        initialConfiguration: () => ({ currency: 'CNY' }),
        insertCommand: INSERT_COMMAND,
        view(node, translate) {
            const { threshold, currency } = node.config;
            const configured = typeof threshold === 'number' && typeof currency === 'string';

            return {
                summary: configured
                    ? `${fromMinorUnits(threshold, currency)} ${currency}`
                    : translate(`${SNIPPET}.setThreshold`),
                tone: configured ? 'brand' : 'attention',
                outputLabels: {
                    [BELOW]: translate(`${SNIPPET}.below`),
                    [AT_OR_ABOVE]: translate(`${SNIPPET}.atOrAbove`),
                },
            };
        },
    });
    designer.registerExtension({
        name: 'payment:transfer-amount',
        setup({ commands }) {
            commands.register({
                name: INSERT_COMMAND,
                canExecute: ({ document }, payload) => {
                    const { connectionId } = payload as ApprovalNodeInsertion;

                    return isTransfer(document) && Boolean(findPlacement(document, connectionId));
                },
                execute: (document, payload) => insertAmountBranch(document, payload as ApprovalNodeInsertion),
            });
        },
    });
}
