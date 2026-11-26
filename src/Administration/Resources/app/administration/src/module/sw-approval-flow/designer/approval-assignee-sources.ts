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
    return withAssigneeSource(node, ROLE_SOURCE, ROLE_VERSION, roleIds.length ? { roleIds } : null);
}

/** Replace one versioned source, or remove it when its control is cleared. @private */
export function withAssigneeSource(
    node: ApprovalDesignNode,
    kind: string,
    version: string,
    options: Record<string, ApprovalJsonValue> | null,
): AssigneeSource[] {
    const sources = assigneeSources(node).filter((source) => {
        if (source.kind === 'core:users') {
            return Boolean(source.userIds?.length);
        }

        return source.kind !== kind || source.version !== version;
    });
    if (options !== null) {
        sources.push({ kind, version, options });
    }

    return sources.length ? sources : [{ kind: 'core:users' }];
}
