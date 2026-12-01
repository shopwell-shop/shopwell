/** @sw-package framework */

/** @public */
export interface ApprovalTaskActionContext {
    businessType: string;
    nodeId: string;
    isAdditionalReview: boolean;
}

/** @public */
export interface ApprovalTaskMenuAction {
    id: string;
    labelSnippet: string;
    icon: string;
    modalComponent: string;
    when?: (context: ApprovalTaskActionContext) => boolean;
}

/** @public */
export class ApprovalTaskActions {
    private readonly actions = new Map<string, ApprovalTaskMenuAction>();

    register(action: ApprovalTaskMenuAction): void {
        if (this.actions.has(action.id)) {
            throw new Error(`Approval task action already registered: ${action.id}`);
        }

        this.actions.set(action.id, action);
    }

    available(context: ApprovalTaskActionContext): ApprovalTaskMenuAction[] {
        return Array.from(this.actions.values()).filter((action) => !action.when || action.when(context));
    }
}

/** @private */
export const approvalDecisionModal = 'sw-approval-flow-decision-modal';

/** @private */
export function createApprovalTaskActions(): ApprovalTaskActions {
    const actions = new ApprovalTaskActions();
    const primaryReview = (context: ApprovalTaskActionContext) => !context.isAdditionalReview;
    actions.register({
        id: 'return',
        labelSnippet: 'sw-approval-flow.decision.return',
        icon: 'regular-reply',
        modalComponent: approvalDecisionModal,
        when: primaryReview,
    });
    actions.register({
        id: 'transfer',
        labelSnippet: 'sw-approval-flow.decision.transfer',
        icon: 'regular-exchange-s',
        modalComponent: approvalDecisionModal,
    });
    actions.register({
        id: 'addSign',
        labelSnippet: 'sw-approval-flow.decision.addSign',
        icon: 'regular-user-plus',
        modalComponent: approvalDecisionModal,
        when: primaryReview,
    });

    return actions;
}
