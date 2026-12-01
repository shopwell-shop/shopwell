/** @sw-package framework */
import type { ApprovalCanvasGraph } from './approval-flow-design.types';
import type { PublishedSchema } from 'src/app/service/form-control-registry';

/** @private */
export interface ApprovalFormEntry {
    type: string;
    version: string;
    label: string | null;
    labelSnippet: string;
}

/** @private */
export interface ActiveApprovalForm {
    bindingId: string;
    schema: PublishedSchema;
}

/** @private */
export interface SubmissionDraft {
    revision: number;
    id: string;
    title: string;
    updatedAt: string;
}

/** @private */
export type SubmissionPayload = {
    bindingId: string;
    values: Record<string, unknown>;
    draftRevision?: number;
};

/** @private */
export type ResubmissionForm = ActiveApprovalForm & {
    entry: ApprovalFormEntry;
    values: Record<string, FormValue>;
};

/** @private */
export type ApprovalDraftForm = ResubmissionForm & { revision: number; title: string };

/** @private */
export type ApprovalView = 'todo' | 'done' | 'started';
/** @private */
export type ApprovalStatus = 'draft' | 'running' | 'suspended' | 'completed' | 'terminated' | 'withdrawn';
/** @private */
export type ApprovalOutcome = 'approved' | 'rejected';
/** @private */
export type ApprovalTaskAction = ApprovalOutcome | 'return' | 'transfer' | 'addSign';
/** @private */
export type FormValue = string | number | boolean | null | FormValue[] | { [key: string]: FormValue };

/** @private */
export interface ApprovalRequest
    extends Pick<Entity<'approval_flow_request'>, 'id' | 'businessType' | 'businessId' | 'submissionRound' | 'instanceId'>,
        Pick<Entity<'approval_flow_instance'>, 'aggregateVersion'> {
    title: string;
    initiatorId: EntityKey<'user'>;
    initiatorName: string | null;
    dueAt?: ApprovalTask['dueAt'];
    createdAt: Entity<'approval_flow_request'>['createdAt'] | null;
    status: ApprovalStatus;
    outcome: ApprovalOutcome | null;
}

interface ApprovalTask extends Pick<Entity<'approval_flow_task'>, 'id' | 'executionId'> {
    assigneeId: EntityKey<'user'>;
    status: 'pending' | 'blocked' | 'approved' | 'rejected' | 'cancelled';
    dueAt: NonNullable<Entity<'approval_flow_task'>['dueAt']> | null;
    blockedTaskId: EntityKey<'approval_flow_task'> | null;
    afterTaskId: EntityKey<'approval_flow_task'> | null;
}

/** @private */
export interface ApprovalDiagram extends ApprovalCanvasGraph {
    id: string;
    draftRevision: number;
    meta: ApprovalCanvasGraph['meta'] & { name: string };
    nodes: (ApprovalCanvasGraph['nodes'][number] & {
        name: string | null;
        labelSnippet: string | null;
        branches: { id: string; label: string | null }[];
    })[];
    takenConnections: string[];
}

/** @private */
export interface ApprovalDetail {
    nextReminderAt: string | null;
    request: ApprovalRequest;
    canResubmitForm: boolean;
    withdrawalAction: { path: string; confirmationSnippet: string } | null;
    withdrawal: { reason: string; withdrawnAt: string | null; aggregateVersion: number } | null;
    form: Record<string, FormValue>;
    formSections?: { id: string; title: string; fields: string[] }[];
    formLabels: Record<
        string,
        {
            title: string;
            labelSnippet: string | null;
            control?: string;
            selectedLabels?: string[];
            columns?: { key: string; label: string; control?: string | null; total?: string | null }[];
        }
    >;
    participantNames: Record<string, string>;
    participantUsernames: Record<string, string>;
    diagrams: ApprovalDiagram[];
    executions: (Pick<Entity<'approval_flow_execution'>, 'id' | 'nodeId' | 'sequence'> & {
        diagramId: string;
        status: 'waiting' | 'awaiting_approval' | 'awaiting_signal' | 'completed' | 'cancelled';
        outcome: ApprovalOutcome | null;
    })[];
    tasks: ApprovalTask[];
    addSigns: {
        taskId: EntityKey<'approval_flow_task'>;
        addedTaskId: EntityKey<'approval_flow_task'>;
        position: 'before' | 'after';
        reason: string;
        addedAt: string | null;
        aggregateVersion: number;
    }[];
    transfers: {
        taskId: EntityKey<'approval_flow_task'>;
        replacementTaskId: EntityKey<'approval_flow_task'>;
        reason: string;
        transferredAt: string | null;
        aggregateVersion: number;
    }[];
    returns: {
        taskId: EntityKey<'approval_flow_task'>;
        targetExecutionId: EntityKey<'approval_flow_execution'>;
        reason: string;
        returnedAt: string | null;
        aggregateVersion: number;
    }[];
    decisions: {
        taskId: EntityKey<'approval_flow_task'>;
        nodeId: string;
        assigneeId: string;
        decision: ApprovalOutcome;
        reason: string;
        decidedAt: string | null;
        aggregateVersion: number;
    }[];
}

/** @private */
export interface ApprovalDecision {
    commandId: string;
    expectedVersion: number;
    outcome: ApprovalOutcome;
    reason: string;
}

/** @private */
export interface ApprovalReturnTarget extends Pick<Entity<'approval_flow_execution'>, 'nodeId' | 'sequence'> {
    executionId: EntityKey<'approval_flow_execution'>;
}

/** @private */
export interface ApprovalReturn {
    commandId: string;
    expectedVersion: number;
    targetExecutionId: string;
    reason: string;
}

/** @private */
export interface ApprovalTaskAssignment {
    commandId: string;
    expectedVersion: number;
    assigneeId: string;
    reason: string;
}

/** @private */
export type ApprovalTransferCandidate = Pick<Entity<'user'>, 'id' | 'name' | 'username'>;

/** @private */
export interface ApprovalDecisionReceipt {
    instanceId: string;
    commandId: string;
    status: 'running';
    aggregateVersion: number;
    outcome: null;
}

/** @private */
export interface ApprovalSearch {
    view: ApprovalView;
    limit: number;
    offset: number;
    status?: ApprovalStatus;
    term?: string;
}

/** @private */
export interface ApprovalPage {
    data: ApprovalRequest[];
    meta: { total: number };
}
