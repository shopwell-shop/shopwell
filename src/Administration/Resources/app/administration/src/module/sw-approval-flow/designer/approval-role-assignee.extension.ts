/** @sw-package framework */
import type { ApprovalAssigneeEditor, ApprovalAssigneeOptions } from './approval-designer.service';
import { sourceLabels } from './approval-assignee-sources';

/** @private */
export function selectedRoleIds(options: ApprovalAssigneeOptions[]): string[] {
    const ids = options.flatMap(({ roleIds }) =>
        Array.isArray(roleIds) ? roleIds.filter((id): id is string => typeof id === 'string') : [],
    );

    return [...new Set(ids)];
}

/** @private */
export const roleAssigneeEditor: ApprovalAssigneeEditor = {
    kind: 'acl:roles',
    version: '1.0.0',
    settingsComponent: 'sw-approval-flow-role-assignee-settings',
    directoryIds: (options, entity) => (entity === 'acl_role' ? selectedRoleIds(options) : []),
    summary(options, translate, names) {
        const ids = selectedRoleIds(options);
        const labels = sourceLabels(ids, names?.roles, (count) => translate('sw-approval-flow.designer.roleCount', count));
        if (ids.some((id) => names?.roles[id])) {
            labels.unshift(translate('sw-approval-flow.designer.reviewerRoles'));
        }

        return labels.join(' · ');
    },
};
