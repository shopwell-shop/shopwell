/** @sw-package framework */
import type { ApprovalJsonValue } from '../approval-flow-design.types';
import type { ApprovalAssigneeToggle } from './approval-designer.service';
import type { ApprovalDesignNode } from './approval-editor-session';

type AssigneeSource = { kind: string; userIds?: string[]; version?: string } & Record<string, ApprovalJsonValue>;

/** @private */
export function assigneeSources(node: ApprovalDesignNode): AssigneeSource[] {
    return (node.config.assignees as AssigneeSource[] | undefined) ?? [];
}

/** @private */
export function reviewerUserIds(node: ApprovalDesignNode): string[] {
    const sources = assigneeSources(node).filter((source) => source.kind === 'core:users');

    return [...new Set(sources.flatMap((source) => source.userIds ?? []))];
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

/** @public */
export interface ApprovalAssigneeNames {
    users: Readonly<Record<string, string>>;
    roles: Readonly<Record<string, string>>;
}

/** @private */
export function sourceLabels(
    ids: string[],
    names: Readonly<Record<string, string>> | undefined,
    countLabel: (count: number) => string,
): string[] {
    const resolved = ids.flatMap((id) => (names?.[id] ? [names[id]] : []));
    const remaining = ids.length - resolved.length;
    return remaining ? [...resolved, countLabel(remaining)] : resolved;
}

/** @private */
export function assigneeSummary(
    node: ApprovalDesignNode,
    toggles: ApprovalAssigneeToggle[],
    translate: (key: string, count?: number) => string,
    names?: ApprovalAssigneeNames,
): string {
    const labels = sourceLabels(reviewerUserIds(node), names?.users, (count) =>
        translate('sw-approval-flow.designer.reviewerCount', count),
    );
    const roleIds = reviewerRoleIds(node);
    if (roleIds.some((id) => names?.roles[id])) {
        labels.push(translate('sw-approval-flow.designer.reviewerRoles'));
    }
    labels.push(...sourceLabels(roleIds, names?.roles, (count) => translate('sw-approval-flow.designer.roleCount', count)));

    for (const source of assigneeSources(node)) {
        if (source.kind === 'core:users' || isRoleSource(source)) {
            continue;
        }

        const toggle = toggles.find(({ kind, version }) => kind === source.kind && version === source.version);
        labels.push(
            translate(toggle?.summarySnippet ?? toggle?.labelSnippet ?? 'sw-approval-flow.designer.dynamicReviewers'),
        );
    }

    return labels.join(' · ');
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
