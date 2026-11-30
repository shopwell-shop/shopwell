/** @sw-package framework */
import ApiService from 'src/core/service/api.service';
import type { HttpClient } from 'src/core/factory/http-client.types';
import type { LoginService } from 'src/core/service/login.service';

import type { ApprovalCanvasGraph } from './approval-flow-design.api.service';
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

type SubmissionPayload = {
    bindingId: string;
    values: Record<string, unknown>;
    draftRevision?: number;
};

type ResubmissionForm = ActiveApprovalForm & {
    entry: ApprovalFormEntry;
    values: Record<string, FormValue>;
};

/** @private */
export type ApprovalDraftForm = ResubmissionForm & { revision: number; title: string };

function formPath(entry: ApprovalFormEntry): string {
    return `/_action/approval-flow/forms/${encodeURIComponent(entry.type)}/${encodeURIComponent(entry.version)}`;
}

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
export interface ApprovalRequest {
    id: string;
    title: string;
    businessType: string;
    businessId: string;
    submissionRound: number;
    instanceId: string;
    initiatorId: string;
    initiatorName: string | null;
    createdAt: string | null;
    status: ApprovalStatus;
    outcome: ApprovalOutcome | null;
    aggregateVersion: number;
}

/** @private */
export interface ApprovalDiagram extends ApprovalCanvasGraph {
    id: string;
    meta: ApprovalCanvasGraph['meta'] & { name: string };
    nodes: (ApprovalCanvasGraph['nodes'][number] & {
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
    diagrams: ApprovalDiagram[];
    executions: {
        id: string;
        nodeId: string;
        sequence: number;
        diagramId: string;
        status: 'waiting' | 'awaiting_approval' | 'awaiting_signal' | 'completed' | 'cancelled';
        outcome: ApprovalOutcome | null;
    }[];
    tasks: {
        id: string;
        executionId: string;
        assigneeId: string;
        status: 'pending' | 'blocked' | 'approved' | 'rejected' | 'cancelled';
        blockedTaskId: string | null;
        afterTaskId: string | null;
    }[];
    addSigns: {
        taskId: string;
        addedTaskId: string;
        position: 'before' | 'after';
        reason: string;
        addedAt: string | null;
        aggregateVersion: number;
    }[];
    transfers: {
        taskId: string;
        replacementTaskId: string;
        reason: string;
        transferredAt: string | null;
        aggregateVersion: number;
    }[];
    returns: {
        taskId: string;
        targetExecutionId: string;
        reason: string;
        returnedAt: string | null;
        aggregateVersion: number;
    }[];
    decisions: {
        taskId: string;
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
export interface ApprovalReturnTarget {
    executionId: string;
    nodeId: string;
    sequence: number;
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
export interface ApprovalTransferCandidate {
    id: string;
    name: string;
}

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

/** @private */
export default class ApprovalFlowApiService extends ApiService {
    constructor(httpClient: HttpClient, loginService: LoginService) {
        super(httpClient, loginService, 'approval-flow', 'application/json');
    }

    availableForms(): Promise<ApprovalFormEntry[]> {
        return this.httpClient
            .get<{ data: ApprovalFormEntry[] }>('/_action/approval-flow/forms', { headers: this.getBasicHeaders() })
            .then((response) => response.data.data);
    }

    resubmissionForm(requestId: string): Promise<ResubmissionForm> {
        return this.httpClient
            .get<ResubmissionForm>(`/_action/approval-flow/requests/${requestId}/resubmission-form`, {
                headers: this.getBasicHeaders(),
            })
            .then((response) => response.data);
    }

    searchDrafts(params: Pick<ApprovalSearch, 'limit' | 'offset' | 'term'>) {
        return this.httpClient
            .get<{ data: SubmissionDraft[]; meta: { total: number } }>('/_action/approval-flow/form-drafts', {
                params,
                headers: this.getBasicHeaders(),
            })
            .then((response) => response.data);
    }

    renameDraft(id: string, revision: number, title: string) {
        return this.httpClient.patch(
            `/_action/approval-flow/form-drafts/${id}`,
            { title },
            {
                params: { revision },
                headers: this.getBasicHeaders(),
            },
        );
    }

    deleteDraft(id: string, revision: number) {
        return this.httpClient.delete(`/_action/approval-flow/form-drafts/${id}`, {
            params: { revision },
            headers: this.getBasicHeaders(),
        });
    }

    resumeDraft(id: string) {
        return this.httpClient
            .get<ApprovalDraftForm>(`/_action/approval-flow/form-drafts/${id}`, { headers: this.getBasicHeaders() })
            .then((response) => response.data);
    }

    saveDraft(entry: ApprovalFormEntry, id: string, payload: SubmissionPayload) {
        return this.httpClient
            .put<{
                revision: number;
            }>(`${formPath(entry)}/drafts/${id}`, payload, { headers: this.getBasicHeaders() })
            .then((response) => response.data);
    }

    activeForm(entry: ApprovalFormEntry): Promise<ActiveApprovalForm> {
        return this.httpClient
            .get<ActiveApprovalForm>(formPath(entry), { headers: this.getBasicHeaders() })
            .then((response) => response.data);
    }

    submitForm(entry: ApprovalFormEntry, submissionId: string, payload: SubmissionPayload): Promise<{ requestId: string }> {
        return this.httpClient
            .put<{
                requestId: string;
            }>(`${formPath(entry)}/submissions/${submissionId}`, payload, { headers: this.getBasicHeaders() })
            .then((response) => response.data);
    }

    search(params: ApprovalSearch): Promise<ApprovalPage> {
        return this.httpClient
            .get<ApprovalPage>('/_action/approval-flow/requests', { params, headers: this.getBasicHeaders() })
            .then((response) => response.data);
    }

    remind(requestId: string) {
        return this.httpClient
            .post<{
                status: 'sent' | 'recent' | 'noPending';
                nextReminderAt: string | null;
            }>(`/_action/approval-flow/requests/${requestId}/remind`, {}, { headers: this.getBasicHeaders() })
            .then((response) => response.data);
    }

    decide(instanceId: string, taskId: string, command: ApprovalDecision): Promise<ApprovalDecisionReceipt> {
        return this.httpClient
            .post<ApprovalDecisionReceipt>(
                `/_action/approval-flow/instances/${instanceId}/tasks/${taskId}/decide`,
                command,
                { headers: this.getBasicHeaders() },
            )
            .then((response) => response.data);
    }

    returnTargets(instanceId: string, taskId: string): Promise<ApprovalReturnTarget[]> {
        return this.httpClient
            .get<{
                data: ApprovalReturnTarget[];
            }>(`/_action/approval-flow/instances/${instanceId}/tasks/${taskId}/return-targets`, {
                headers: this.getBasicHeaders(),
            })
            .then((response) => response.data.data);
    }

    returnTask(instanceId: string, taskId: string, command: ApprovalReturn): Promise<ApprovalDecisionReceipt> {
        return this.httpClient
            .post<ApprovalDecisionReceipt>(
                `/_action/approval-flow/instances/${instanceId}/tasks/${taskId}/return`,
                command,
                { headers: this.getBasicHeaders() },
            )
            .then((response) => response.data);
    }

    transferCandidates(instanceId: string, taskId: string, term: string): Promise<ApprovalTransferCandidate[]> {
        return this.httpClient
            .get<{
                data: ApprovalTransferCandidate[];
            }>(`/_action/approval-flow/instances/${instanceId}/tasks/${taskId}/transfer-candidates`, {
                params: { term },
                headers: this.getBasicHeaders(),
            })
            .then((response) => response.data.data);
    }

    transferTask(instanceId: string, taskId: string, command: ApprovalTaskAssignment): Promise<ApprovalDecisionReceipt> {
        return this.httpClient
            .post<ApprovalDecisionReceipt>(
                `/_action/approval-flow/instances/${instanceId}/tasks/${taskId}/transfer`,
                command,
                { headers: this.getBasicHeaders() },
            )
            .then((response) => response.data);
    }

    addSign(instanceId: string, taskId: string, command: ApprovalTaskAssignment): Promise<ApprovalDecisionReceipt> {
        return this.httpClient
            .post<ApprovalDecisionReceipt>(
                `/_action/approval-flow/instances/${instanceId}/tasks/${taskId}/add-sign`,
                command,
                { headers: this.getBasicHeaders() },
            )
            .then((response) => response.data);
    }

    approveAndAddSign(
        instanceId: string,
        taskId: string,
        command: ApprovalTaskAssignment,
    ): Promise<ApprovalDecisionReceipt> {
        return this.httpClient
            .post<ApprovalDecisionReceipt>(
                `/_action/approval-flow/instances/${instanceId}/tasks/${taskId}/approve-and-add-sign`,
                command,
                { headers: this.getBasicHeaders() },
            )
            .then((response) => response.data);
    }

    async withdraw(path: string, reason: string): Promise<void> {
        await this.httpClient.post(`/_action/${path}`, { reason }, { headers: this.getBasicHeaders() });
    }

    detail(id: string): Promise<ApprovalDetail> {
        return this.httpClient
            .get<ApprovalDetail>(`/_action/approval-flow/requests/${id}`, { headers: this.getBasicHeaders() })
            .then((response) => response.data);
    }
}
