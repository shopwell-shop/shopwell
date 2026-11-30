/** @sw-package framework */
import ApprovalFlowApiService from './approval-flow.api.service';
import type { HttpClient } from 'src/core/factory/http-client.types';
import type { LoginService } from 'src/core/service/login.service';

describe('approval flow queries', () => {
    it('uses authenticated requests and preserves the selected queue and pagination', async () => {
        const list = { data: [], meta: { total: 0 } };
        const get = jest.fn().mockResolvedValue({ data: list });
        const service = new ApprovalFlowApiService(
            { get } as unknown as HttpClient,
            { getToken: () => 'approval-token' } as LoginService,
        );

        expect(await service.search({ view: 'done', limit: 25, offset: 50, status: 'completed' })).toEqual(list);

        expect(get).toHaveBeenCalledWith('/_action/approval-flow/requests', {
            params: { view: 'done', limit: 25, offset: 50, status: 'completed' },
            headers: {
                Accept: 'application/json',
                Authorization: 'Bearer approval-token',
                'Content-Type': 'application/json',
                'sw-language-id': Shopwell.Context.api.languageId,
            },
        });
        await service.detail('request-id');
        expect(get).toHaveBeenLastCalledWith('/_action/approval-flow/requests/request-id', {
            headers: {
                Accept: 'application/json',
                Authorization: 'Bearer approval-token',
                'Content-Type': 'application/json',
                'sw-language-id': Shopwell.Context.api.languageId,
            },
        });
    });

    it('loads employee forms and puts the submission against the selected version and binding', async () => {
        const entry = { type: 'approval:transfer', version: '1.0.0', label: null, labelSnippet: 'transfer' };
        const active = { bindingId: 'binding', schema: { properties: {} } };
        const receipt = { requestId: 'request', instanceId: 'instance' };
        const get = jest
            .fn()
            .mockResolvedValueOnce({ data: { data: [entry] } })
            .mockResolvedValueOnce({ data: active });
        const put = jest.fn().mockResolvedValue({ data: receipt });
        const service = new ApprovalFlowApiService(
            { get, put } as unknown as HttpClient,
            { getToken: () => 'approval-token' } as LoginService,
        );

        expect(await service.availableForms()).toEqual([entry]);
        expect(await service.activeForm(entry)).toEqual(active);
        expect(
            await service.submitForm(entry, 'submission', { bindingId: active.bindingId, values: { amount: 1250 } }),
        ).toEqual(receipt);
        const path = '/_action/approval-flow/forms/approval%3Atransfer/1.0.0';
        const config = { headers: service.getBasicHeaders() };
        expect(get).toHaveBeenLastCalledWith(path, config);
        expect(put).toHaveBeenCalledWith(
            path + '/submissions/submission',
            { bindingId: 'binding', values: { amount: 1250 } },
            config,
        );
    });

    it('preserves authorization and load failures for the page to present', async () => {
        const failure = new Error('Forbidden');
        const service = new ApprovalFlowApiService(
            { get: jest.fn().mockRejectedValue(failure) } as unknown as HttpClient,
            { getToken: () => 'approval-token' } as LoginService,
        );

        await expect(service.detail('request-id')).rejects.toBe(failure);
    });
    it('posts an exact personal decision command and returns its committed receipt', async () => {
        const receipt = {
            instanceId: 'instance',
            commandId: 'command',
            status: 'running',
            aggregateVersion: 4,
            outcome: null,
        };
        const post = jest.fn().mockResolvedValue({ data: receipt });
        const service = new ApprovalFlowApiService(
            { post } as unknown as HttpClient,
            { getToken: () => 'approval-token' } as LoginService,
        );
        const command = { commandId: 'command', expectedVersion: 3, outcome: 'approved' as const, reason: 'Reviewed.' };

        expect(await service.decide('instance', 'task', command)).toEqual(receipt);
        expect(post).toHaveBeenCalledWith('/_action/approval-flow/instances/instance/tasks/task/decide', command, {
            headers: {
                Accept: 'application/json',
                Authorization: 'Bearer approval-token',
                'Content-Type': 'application/json',
                'sw-language-id': Shopwell.Context.api.languageId,
            },
        });
    });
});
