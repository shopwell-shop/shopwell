/** @sw-package framework */
import type { ApprovalJsonValue } from '../approval-flow-design.types';
import type ApprovalDesignerService from './approval-designer.service';
import type { ApprovalAssigneeOptions, ApprovalAssigneeEditor } from './approval-designer.service';
import type { ApprovalDesignNode } from './approval-editor-session';

type AssigneeSource = { kind: string; userIds?: string[]; version?: string; options?: ApprovalAssigneeOptions } & Record<
    string,
    ApprovalJsonValue
>;

/** @private */
export function assigneeSources(node: ApprovalDesignNode): AssigneeSource[] {
    return (node.config.assignees as AssigneeSource[] | undefined) ?? [];
}

/** @private */
export function reviewerUserIds(node: ApprovalDesignNode): string[] {
    const sources = assigneeSources(node).filter((source) => source.kind === 'core:users');

    return [...new Set(sources.flatMap((source) => source.userIds ?? []))];
}

type SourceIdentity = Pick<ApprovalAssigneeEditor, 'kind' | 'version'>;

function matchesSource(source: AssigneeSource, identity: SourceIdentity): boolean {
    return source.kind === identity.kind && source.version === identity.version;
}

/** @private */
export function assigneeOptions(node: ApprovalDesignNode, identity: SourceIdentity): ApprovalAssigneeOptions[] {
    return assigneeSources(node)
        .filter((source) => matchesSource(source, identity))
        .map((source) => source.options ?? {});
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
    designer: ApprovalDesignerService,
    translate: (key: string, count?: number) => string,
    names?: ApprovalAssigneeNames,
): string {
    const labels = sourceLabels(reviewerUserIds(node), names?.users, (count) =>
        translate('sw-approval-flow.designer.reviewerCount', count),
    );
    const editors = designer.getAssigneeEditors();
    for (const editor of editors) {
        const options = assigneeOptions(node, editor);
        if (options.length) {
            const summary = editor.summary(options, translate, names);
            if (summary) {
                labels.push(summary);
            }
        }
    }

    const toggles = designer.getAssigneeToggles();
    for (const source of assigneeSources(node)) {
        if (source.kind === 'core:users' || editors.some((editor) => matchesSource(source, editor))) {
            continue;
        }

        const toggle = toggles.find((item) => matchesSource(source, item));
        labels.push(
            translate(toggle?.summarySnippet ?? toggle?.labelSnippet ?? 'sw-approval-flow.designer.dynamicReviewers'),
        );
    }

    return labels.join(' · ');
}

/** Replace only the matching version’s entries, preserving the order of all other sources. @private */
export function withAssigneeOptions(
    node: ApprovalDesignNode,
    { kind, version }: SourceIdentity,
    options: ApprovalAssigneeOptions[],
): AssigneeSource[] {
    const replacements = options.map((entry) => ({ kind, version, options: entry }));
    const sources: AssigneeSource[] = [];
    let index = 0;
    for (const source of assigneeSources(node)) {
        if (source.kind === kind && source.version === version) {
            if (index < replacements.length) {
                sources.push(replacements[index++]);
            }
        } else if (source.kind !== 'core:users' || source.userIds?.length) {
            sources.push(source);
        }
    }

    sources.push(...replacements.slice(index));

    return sources.length ? sources : [{ kind: 'core:users' }];
}
