/** @sw-package framework */
import type { ApprovalJsonValue } from '../service/approval-flow-design.api.service';
import type { ApprovalDesignNode } from './approval-editor-session';

type AssigneeSource = { kind: string; userIds?: string[]; version?: string } & Record<string, ApprovalJsonValue>;

/** @private */
export function assigneeSources(node: ApprovalDesignNode): AssigneeSource[] {
    return (node.config.assignees as AssigneeSource[] | undefined) ?? [];
}

/** @private */
export function isInitiatorSource(source: AssigneeSource): boolean {
    return source.kind === 'core:initiator' && source.version === '1.0.0';
}

const ROLE_SOURCE = 'acl:roles';
const ROLE_VERSION = '1.0.0';

function isRoleSource(source: AssigneeSource): boolean {
    return source.kind === ROLE_SOURCE && source.version === ROLE_VERSION;
}

/** @private */
export function reviewerRoleIds(node: ApprovalDesignNode): string[] {
    const roleIds = assigneeSources(node)
        .filter(isRoleSource)
        .flatMap((source) => {
            const options = source.options as { roleIds?: string[] };

            return Array.isArray(options?.roleIds) ? options.roleIds : [];
        });

    return [...new Set(roleIds)];
}

/** @private */
export function withReviewerRoles(node: ApprovalDesignNode, roleIds: string[]): AssigneeSource[] {
    const sources = assigneeSources(node).filter(
        (source) => !isRoleSource(source) && (source.kind !== 'core:users' || source.userIds?.length),
    );
    if (roleIds.length) {
        sources.push({ kind: ROLE_SOURCE, version: ROLE_VERSION, options: { roleIds } });
    }

    return sources.length ? sources : [{ kind: 'core:users' }];
}
