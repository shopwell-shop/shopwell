/** @sw-package framework */
import { approvalReviewFields } from './approval-review-fields';
import { assigneeOptions, assigneeSummary, reviewerUserIds } from './approval-assignee-sources';
import type ApprovalDesignerService from './approval-designer.service';

function initialApprovalConfiguration() {
    return {
        assignees: [{ kind: 'core:users' }],
        policy: { kind: 'core:all', reject: 'veto' },
        fields: [],
        emptyAssignees: 'incident',
    };
}

/** @private */
export function registerApprovalNode(designer: ApprovalDesignerService): void {
    designer.registerNode('core:approval@1.0.0', {
        duplicable: true,
        reorderable: true,
        reviewFields: approvalReviewFields,
        directoryIds: (node, entity) => {
            const ids = entity === 'user' ? reviewerUserIds(node) : [];
            for (const editor of designer.getAssigneeEditors()) {
                const options = assigneeOptions(node, editor);
                if (options.length && editor.directoryIds) {
                    ids.push(...editor.directoryIds(options, entity));
                }
            }

            return ids;
        },
        sharedBranchInputs: ['in'],
        icon: 'regular-check-circle',
        settingsComponent: 'sw-approval-flow-node-settings',
        initialConfiguration: initialApprovalConfiguration,
        branchConfiguration: {
            condition: (config) => ({ ...config, assignees: [{ kind: 'core:users' }] }),
            parallel: initialApprovalConfiguration,
        },
        view: (node, translate, _business, names) => {
            const summary = assigneeSummary(node, designer, translate, names);

            return {
                title: translate('sw-approval-flow.designer.reviewers'),
                tone: summary ? 'brand' : 'attention',
                summary: summary || translate('sw-approval-flow.designer.noReviewers'),
            };
        },
    });
}
