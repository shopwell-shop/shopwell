/** @sw-package framework */
import type { VueWrapper } from '@vue/test-utils';
import { flushPromises, mount } from '@vue/test-utils';
import type { ApprovalDesignGraph, ApprovalRoutePreview } from '../../service/approval-flow-design.api.service';

const graph: ApprovalDesignGraph = {
    schemaVersion: '1.0.0',
    id: 'transfer',
    meta: { name: 'Transfer', editingMode: 'oa', formSchemaRef: 'payment:transfer' },
    nodes: [],
    connections: [],
    layout: { algorithm: 'core:layered', nodes: [] },
    extensions: {},
};

async function createWrapper() {
    const previewRoute = jest.fn<Promise<ApprovalRoutePreview>, unknown[]>();
    const fields = await wrapTestComponent('sw-finance-transfer-preview-fields', { sync: true });
    const wrapper: VueWrapper = mount(await wrapTestComponent('sw-approval-flow-route-preview', { sync: true }), {
        props: { graph, views: { review: { title: 'Review' } }, formComponent: 'sw-finance-transfer-preview-fields' },
        global: {
            provide: { approvalFlowDesignApiService: { previewRoute } },
            stubs: {
                'sw-finance-transfer-preview-fields': fields,
                'sw-entity-single-select': {
                    template: '<button class="requester" @click="$emit(\'update:value\', \'alice\')">Alice</button>',
                },
                'mt-text-field': {
                    props: ['modelValue', 'label'],
                    template:
                        '<input :value="modelValue" :aria-label="label" @input="$emit(\'update:model-value\', $event.target.value)">',
                },
                'mt-button': { template: '<button><slot/></button>' },
                'mt-icon': true,
                'mt-banner': { template: '<div role="alert"><slot/></div>' },
            },
        },
    });

    return { wrapper, previewRoute };
}

describe('approval route preview', () => {
    it('uses the selected requester and exact currency units, and discards an outdated run', async () => {
        const { wrapper, previewRoute } = await createWrapper();
        const run = wrapper.get('button[variant="primary"]');
        const [currency, amount] = wrapper.findAll('input');
        expect(run.attributes('disabled')).toBeDefined();
        await wrapper.get('.requester').trigger('click');
        await amount.setValue('1000.05');

        let finish!: (value: ApprovalRoutePreview) => void;
        previewRoute.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finish = resolve;
                }),
        );
        await run.trigger('click');
        expect(previewRoute).toHaveBeenCalledWith(graph, 'alice', { currency: 'CNY', amount: 100005 });
        await currency.setValue('JPY');
        expect(run.attributes('disabled')).toBeDefined();
        finish({ steps: [], names: {} });
        await flushPromises();
        expect(wrapper.emitted('trace')?.at(-1)).toEqual([null]);

        await amount.setValue('500');
        const result = {
            steps: [{ nodeId: 'review', policy: 'core:all', assigneeIds: ['alice'] }],
            names: { alice: 'Alice Zhang' },
        };
        previewRoute.mockResolvedValueOnce(result);
        await run.trigger('click');
        await flushPromises();
        expect(previewRoute).toHaveBeenLastCalledWith(graph, 'alice', { currency: 'JPY', amount: 500 });
        expect(wrapper.emitted('trace')?.at(-1)).toEqual([result]);
        await wrapper.setProps({ preview: result });
        expect(wrapper.get('ol').text()).toContain('Alice Zhang');
        await wrapper.get('li button').trigger('click');
        expect(wrapper.emitted('focus-node')).toEqual([['review']]);
        wrapper.unmount();
    });

    it('focuses the first blocked node and forwards graph validation errors to the designer', async () => {
        const { wrapper, previewRoute } = await createWrapper();
        await wrapper.get('.requester').trigger('click');
        await wrapper.findAll('input')[1].setValue('1');
        const run = wrapper.get('button[variant="primary"]');
        const result = { steps: [{ nodeId: 'review', problem: 'waiting' }], names: {} };
        previewRoute.mockResolvedValueOnce(result);
        await run.trigger('click');
        await flushPromises();
        expect(wrapper.emitted('focus-node')).toEqual([['review']]);

        previewRoute.mockRejectedValueOnce({
            response: { data: { errors: [{ detail: 'Invalid branch', meta: { parameters: { path: '/connections/0' } } }] } },
        });
        await run.trigger('click');
        await flushPromises();
        expect(wrapper.get('[role="alert"]').text()).toContain('Invalid branch');
        expect(wrapper.emitted('focus-diagnostic')).toEqual([['/connections/0']]);
        wrapper.unmount();
    });
});
