/** @sw-package framework */
import { flushPromises, shallowMount } from '@vue/test-utils';
import ApprovalDesignerService from '../../designer/approval-designer.service';
import { connectedGraph } from '../../page/sw-approval-flow-designer/index.spec/fixtures';

const draft = connectedGraph();
draft.nodes[1].type = 'example:limit';
draft.nodes[1].name = 'Limit check';
draft.nodes[1].config = { threshold: 500 };
const previous = structuredClone(draft);
previous.nodes[1].config.threshold = 250;
const release = { draftRevision: 2, graphJson: JSON.stringify(previous) };

async function mountReview(search: jest.Mock) {
    const designer = new ApprovalDesignerService();
    designer.registerNode('example:limit@1.0.0', {
        initialConfiguration: () => ({}),
        settingsComponent: 'limit-settings',
        reviewFields: (node) => ({
            threshold: { label: 'Spending limit', value: '$' + JSON.stringify(node.config.threshold) },
        }),
    });
    const wrapper = shallowMount(await wrapTestComponent('sw-approval-flow-publication-review', { sync: true }), {
        props: { definitionId: 'flow', revision: 3, graph: draft },
        global: {
            provide: {
                approvalDesignerService: designer,
                acl: { can: () => false },
                repositoryFactory: { create: () => ({ search }) },
            },
            stubs: {
                'sw-approval-flow-version-comparison': await wrapTestComponent('sw-approval-flow-version-comparison', {
                    sync: true,
                }),
                'mt-banner': { template: '<div><slot/></div>' },
                'mt-button': { template: '<button><slot/></button>' },
                'mt-icon': true,
                'mt-loader': true,
                'mt-badge': { template: '<span><slot/></span>' },
                'router-link': { props: ['to'], template: '<a :href="to.query.node"><slot/></a>' },
            },
        },
    });
    await flushPromises();
    return wrapper;
}

describe('publication review', () => {
    it('shows before and after for an extension field and links to the matching draft node', async () => {
        const wrapper = await mountReview(jest.fn().mockResolvedValue([release]));
        expect(wrapper.get('a[href="approval"]').text()).toBe('Limit check · Spending limit');
        expect(wrapper.text()).toContain('$250 → $500');
        expect(wrapper.findAll('li')).toHaveLength(1);
        wrapper.unmount();
    });
    it('distinguishes an unavailable baseline from a first publication and supports retry', async () => {
        const wrapper = await mountReview(jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue([]));
        expect(wrapper.get('[role="alert"]').text()).toContain('sw-approval-flow.review.loadError');
        expect(wrapper.find('h3').exists()).toBe(false);
        await wrapper.get('button').trigger('click');
        await flushPromises();
        expect(wrapper.get('h3').text()).toContain('sw-approval-flow.review.first');
        expect(wrapper.findAll('li')).toHaveLength(draft.nodes.length);
        wrapper.unmount();
    });
});
