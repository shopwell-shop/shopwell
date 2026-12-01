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
export function createApprovalTaskActions(): ApprovalTaskActions {
    const actions = new ApprovalTaskActions();
    actions.register({
        id: 'transfer',
        labelSnippet: 'sw-approval-flow.decision.transfer',
        icon: 'regular-exchange-s',
        modalComponent: 'sw-approval-flow-decision-modal',
    });

    return actions;
}
