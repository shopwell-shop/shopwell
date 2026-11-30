/** @sw-package framework */
import ApiService from 'src/core/service/api.service';
import type { HttpClient } from 'src/core/factory/http-client.types';
import type { LoginService } from 'src/core/service/login.service';

import type {
    ApprovalDesignCatalog,
    ApprovalDesignDraft,
    ApprovalGraphDiagnostic,
    ApprovalReleaseActivation,
} from '../approval-flow-design.types';

/** @public */
export type { ApprovalDesignGraph } from '../approval-flow-design.types';

/** @private */
export default class ApprovalFlowDesignApiService extends ApiService {
    constructor(httpClient: HttpClient, loginService: LoginService) {
        super(httpClient, loginService, 'approval-flow', 'application/json');
    }

    catalog(): Promise<ApprovalDesignCatalog> {
        return this.httpClient
            .get<ApprovalDesignCatalog>('/_action/approval-flow/design/catalog', { headers: this.getBasicHeaders() })
            .then((response) => response.data);
    }

    diagnose(graphJson: string): Promise<ApprovalGraphDiagnostic[]> {
        return this.httpClient
            .post<
                ApprovalGraphDiagnostic[]
            >('/_action/approval-flow/design/diagnose', { graphJson }, { headers: this.getBasicHeaders() })
            .then((response) => response.data);
    }

    createDraft(name: string, graphJson: string): Promise<ApprovalDesignDraft> {
        return this.httpClient
            .post<ApprovalDesignDraft>(
                '/_action/approval-flow/design/drafts',
                { name, graphJson },
                { headers: this.getBasicHeaders() },
            )
            .then((response) => response.data);
    }

    saveDraft(definitionId: string, expectedRevision: number, graphJson: string): Promise<ApprovalDesignDraft> {
        return this.httpClient
            .patch<ApprovalDesignDraft>(
                `/_action/approval-flow/design/drafts/${definitionId}`,
                { expectedRevision, graphJson },
                { headers: this.getBasicHeaders() },
            )
            .then((response) => response.data);
    }

    previewPublication(definitionId: string, expectedRevision: number): Promise<{ contentHash: string }> {
        return this.httpClient
            .post<{
                contentHash: string;
            }>(
                `/_action/approval-flow/design/drafts/${definitionId}/publication-preview`,
                { expectedRevision },
                { headers: this.getBasicHeaders() },
            )
            .then((response) => response.data);
    }

    publish(definitionId: string, expectedRevision: number, expectedHash: string): Promise<void> {
        return this.httpClient
            .post(
                `/_action/approval-flow/design/drafts/${definitionId}/publish`,
                { expectedRevision, expectedHash },
                { headers: this.getBasicHeaders() },
            )
            .then(() => undefined);
    }

    activateRelease(releaseId: string, activation: ApprovalReleaseActivation): Promise<void> {
        return this.httpClient
            .post(`/_action/approval-flow/design/releases/${releaseId}/activate`, activation, {
                headers: this.getBasicHeaders(),
            })
            .then(() => undefined);
    }
}
