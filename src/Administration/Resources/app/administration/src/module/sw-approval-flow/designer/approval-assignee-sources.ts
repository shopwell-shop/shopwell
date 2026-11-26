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
