/** @sw-package framework */
import ApiService from 'src/core/service/api.service';
import type { HttpClient } from 'src/core/factory/http-client.types';
import type { LoginService } from 'src/core/service/login.service';
import type { FormDesign } from '../form-layout';

/** @private */
export interface FormCatalog {
    templates: (FormDesign & { id: string; snippet: string | null })[];
    palette: Record<string, { snippet: string; icon: string; illustration: string | null; groupSnippet: string }>;
    controls: Record<
        string,
        {
            type: string;
            snippet: string | null;
            previewComponent: string | null;
            settingsProps?: Record<string, unknown>;
            settingsComponent: string | null;
            visibilityOptionsSetting: string | null;
        }
    >;
}

/** @private */
export default class FormDesignApiService extends ApiService {
    constructor(httpClient: HttpClient, loginService: LoginService) {
        super(httpClient, loginService, 'form-design', 'application/json');
    }

    async catalog(): Promise<FormCatalog> {
        const response = await this.httpClient.get<FormCatalog>('/_action/form-design/catalog', {
            headers: this.getBasicHeaders(),
        });
        return response.data;
    }

    async save(id: string, revision: number, design: FormDesign): Promise<number> {
        const response = await this.httpClient.put<{ revision: number }>(`/_action/form-design/${id}/${revision}`, design, {
            headers: this.getBasicHeaders(),
        });
        return response.data.revision;
    }

    async publish(id: string, revision: number): Promise<string> {
        const response = await this.httpClient.post<{ releaseId: string }>(
            `/_action/form-design/${id}/${revision}/publish`,
            {},
            { headers: this.getBasicHeaders() },
        );
        return response.data.releaseId;
    }
}
