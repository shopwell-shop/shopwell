/** @sw-package framework */
import { flushPromises } from '@vue/test-utils';
import type { ApprovalRoutePreview } from '../../../service/approval-flow-design.api.service';
import { connectedGraph, createWrapper, preview, subflow } from './fixtures';

describe('approval designer route preview', () => {
    it('projects a trial onto the canvas and restores the draft view on close', async () => {
        const document = connectedGraph();
        document.nodes[0].config.businessType = 'payment:transfer';
        const { wrapper, focusCanvas, saveDraft } = await createWrapper(true, document);

        await wrapper.get('[aria-pressed="false"][variant="secondary"]').trigger('click');
        const panel = wrapper.getComponent({ name: 'sw-approval-flow-route-preview' });
        expect(panel.props('formComponent')).toBe('sw-finance-transfer-preview-fields');
        expect(panel.props('graph')).toEqual(document);

        await panel.get('.trace').trigger('click');
        await panel.get('.focus').trigger('click');
        await flushPromises();
        const canvas = wrapper.getComponent({ name: 'sw-approval-flow-canvas' });
        expect(canvas.props('preview')).toEqual(preview);
        expect(focusCanvas).toHaveBeenCalledWith('node', 'approval');

        await panel.get('.follow').trigger('click');
        await flushPromises();
        await canvas.get('.select-output').trigger('click');
        await flushPromises();
        expect(wrapper.findComponent({ name: 'sw-approval-flow-route-preview' }).exists()).toBe(true);
        await panel.get('.close').trigger('click');
        await flushPromises();
        expect(canvas.props('preview')).toBeNull();
        expect(saveDraft).not.toHaveBeenCalled();
        wrapper.unmount();
    });

    it('reuses the sample on the edited draft and drops it when another draft opens', async () => {
        const document = connectedGraph();
        document.nodes[0].config.businessType = 'payment:transfer';
        const path = '/limits/0';
        const start = {
            ...subflow,
            type: 'core:start',
            key: 'core:start@1.0.0',
            presentation: {
                view: () => ({
                    explainOutput: () => ({
                        summary: 'Default route',
                        comparisons: [{ condition: 'Limit < 1000', actual: '2000', configurationPath: path }],
                    }),
                }),
            },
        };
        const { wrapper, previewRoute } = await createWrapper(true, document, [start], undefined, { withPreviewForm: true });
        const openPreview = () => wrapper.get('[aria-pressed="false"]');
        const run = () => wrapper.get('aside button[variant="primary"]');
        const result = { steps: [{ nodeId: 'start', configurationPath: '/limits', connectionIds: ['line'] }], names: {} };
        previewRoute.mockResolvedValue(result);

        await openPreview().trigger('click');
        await wrapper.get('.requester').trigger('click');
        await wrapper.findAll('aside input')[1].setValue('2000');
        await run().trigger('click');
        await flushPromises();
        await wrapper.get('li button[aria-expanded="false"]').trigger('click');
        await wrapper.get('dt button').trigger('click');
        expect(wrapper.get('.focused-rule').text()).toBe(path);
        const config = { ...document.nodes[0].config, limits: [3000] };
        await wrapper.get('.update-limit').trigger('click');
        await flushPromises();

        await openPreview().trigger('click');
        expect(wrapper.find('aside ol').exists()).toBe(false);
        let finish!: (value: ApprovalRoutePreview) => void;
        previewRoute.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finish = resolve;
                }),
        );
        await run().trigger('click');
        const updated = { ...document, nodes: [{ ...document.nodes[0], config }, document.nodes[1]] };
        const sample = { currency: 'CNY', amount: 200000 };
        expect(previewRoute.mock.calls).toEqual([
            [document, 'alice', sample],
            [updated, 'alice', sample],
        ]);
        await wrapper.get('[aria-pressed="true"]').trigger('click');
        finish(result);
        await flushPromises();
        expect(wrapper.getComponent({ name: 'sw-approval-flow-canvas' }).props('preview')).toBeNull();

        await wrapper.setProps({ definitionId: 'another-draft' });
        await flushPromises();
        await openPreview().trigger('click');
        expect(wrapper.get('aside button[variant="primary"]').attributes('disabled')).toBeDefined();
        expect(wrapper.findAll<HTMLInputElement>('aside input')[1].element.value).toBe('');
        wrapper.unmount();
    });
});
