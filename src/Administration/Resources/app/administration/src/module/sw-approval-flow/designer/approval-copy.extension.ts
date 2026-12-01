/** @sw-package framework */
import { approvalInboxViews } from '../approval-inbox-views';
import type ApprovalDesignerService from './approval-designer.service';
import type { ApprovalDesignNode } from './approval-editor-session';
import { sourceLabels } from './approval-assignee-sources';

/** @private */
export function registerCopyInbox(): void {
    approvalInboxViews.register('copied');
}

/** @private */
export function copyRecipientIds(node: ApprovalDesignNode): string[] {
    return (node.config.recipientIds ?? []) as string[];
}

/** @private */
export function registerCopyNode(designer: ApprovalDesignerService): void {
    designer.registerNode('core:copy@1.0.0', {
        icon: 'regular-envelope',
        settingsComponent: 'sw-approval-flow-copy-settings',
        directoryIds: (node, entity) => (entity === 'user' ? copyRecipientIds(node) : []),
        duplicable: true,
        reorderable: true,
        sharedBranchInputs: ['in'],
        initialConfiguration: () => ({ recipientIds: [], fields: [] }),
        view: (node, translate, _business, names) => {
            const labels = sourceLabels(copyRecipientIds(node), names?.users, (count) =>
                translate('sw-approval-flow.designer.recipientCount', count),
            );
            return {
                tone: labels.length ? 'brand' : 'attention',
                summary: labels.join(' · ') || translate('sw-approval-flow.designer.selectRecipients'),
            };
        },
        reviewFields: (_node, view, translate) => ({
            recipientIds: { label: translate('sw-approval-flow.designer.recipients'), value: view.summary },
            fields: { label: translate('sw-approval-flow.designer.copyFieldAccess') },
        }),
    });
}
