/** @sw-package framework */
import ApiService from 'src/core/service/api.service';
import type { HttpClient } from 'src/core/factory/http-client.types';
import type { LoginService } from 'src/core/service/login.service';

import type {
    ApprovalFormEntry,
    ActiveApprovalForm,
    SubmissionDraft,
    SubmissionPayload,
    ResubmissionForm,
    ApprovalDraftForm,
    ApprovalDetail,
    ApprovalDecision,
    ApprovalReturnTarget,
    ApprovalReturn,
    ApprovalTaskAssignment,
    ApprovalTransferCandidate,
    ApprovalDecisionReceipt,
    ApprovalSearch,
    ApprovalPage,
} from '../approval-flow.types';

function formPath(entry: ApprovalFormEntry): string {
    return `/_action/approval-flow/forms/${encodeURIComponent(entry.type)}/${encodeURIComponent(entry.version)}`;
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
