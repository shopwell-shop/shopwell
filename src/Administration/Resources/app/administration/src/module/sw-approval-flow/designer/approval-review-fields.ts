/** @sw-package framework */
import type { ApprovalNodePresentation } from './approval-designer.service';

/** @private */
export const approvalReviewFields: NonNullable<ApprovalNodePresentation['reviewFields']> = (node, view, translate) => {
    const policy = node.config.policy as { kind?: string } | undefined;
    return {
        assignees: { label: translate('sw-approval-flow.designer.reviewers'), value: view.summary },
        policy: {
            label: translate('sw-approval-flow.designer.approvalPolicy'),
            value: policy?.kind?.startsWith('core:')
                ? translate('sw-approval-flow.designer.policy.' + policy.kind.replace(':', '.'))
                : policy?.kind,
        },
        fields: { label: translate('sw-approval-flow.designer.fieldAccess.title') },
        timeout: { label: translate('sw-approval-flow.designer.timeoutMinutes') },
    };
};
