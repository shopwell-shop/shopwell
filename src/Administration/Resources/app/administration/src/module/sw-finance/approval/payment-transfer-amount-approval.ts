/** @sw-package framework */
import type { ApprovalNodeInsertion } from 'src/module/sw-approval-flow/designer/approval-designer.service';
import type { ApprovalDesignGraph } from 'src/module/sw-approval-flow/service/approval-flow-design.api.service';
import {
    findApprovalBranchPlacement,
    insertApprovalBranch,
} from 'src/module/sw-approval-flow/designer/approval-branch-insertion';
import { fromMinorUnits } from '../service/payment-transfer.api.service';

const BUSINESS_TYPE = 'payment:transfer';
const NODE_KEY = 'payment:transfer-amount@1.0.0';
const INSERT_COMMAND = 'payment:insert-transfer-amount';
const BELOW = 'below';
const AT_OR_ABOVE = 'atOrAbove';
const SNIPPET = 'sw-finance.transfer.approvalAmount';

function isTransfer(document: ApprovalDesignGraph): boolean {
    return document.nodes.some((node) => node.type === 'core:start' && node.config.businessType === BUSINESS_TYPE);
}

/** @private */
export function registerPaymentTransferAmountApproval(designer: ServiceContainer['approvalDesignerService']): void {
    designer.registerNode(NODE_KEY, {
        icon: 'regular-money-bill',
        settingsComponent: 'sw-finance-transfer-amount-settings',
        picker: {
            groupSnippet: `${SNIPPET}.group`,
            when: (document, connectionId) =>
                isTransfer(document) &&
                (connectionId === undefined || Boolean(findApprovalBranchPlacement(document, connectionId, designer))),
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

                    return isTransfer(document) && Boolean(findApprovalBranchPlacement(document, connectionId, designer));
                },
                execute(document, payload) {
                    const insertion = payload as ApprovalNodeInsertion;
                    const placement = findApprovalBranchPlacement(document, insertion.connectionId, designer);
                    return placement
                        ? insertApprovalBranch(document, insertion, placement, { original: BELOW, added: AT_OR_ABOVE })
                        : document;
                },
            });
        },
    });
}
