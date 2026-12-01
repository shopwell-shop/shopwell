/** @sw-package framework */
import { flushPromises, shallowMount } from '@vue/test-utils';

import ApprovalDesignerService from '../../designer/approval-designer.service';
import { connectedGraph } from '../../page/sw-approval-flow-designer/index.spec/fixtures';

const business = {
    key: 'payment:transfer@1.0.0',
    type: 'payment:transfer',
    version: '1.0.0',
    labelSnippet: 'sw-finance.navigation.transfer',
    formSchema: '{}',
    formSchemaId: 'payment:transfer',
    formSchemaHash: 'hash',
};

const nextBusiness = { ...business, key: 'payment:transfer@2.0.0', version: '2.0.0' };
const graph = connectedGraph();
graph.nodes[1].name = 'Finance review';
const previous = structuredClone(graph);
previous.nodes[1].name = 'Manager review';
const activeRelease = { id: 'previous-release', draftRevision: 2, graphJson: JSON.stringify(previous) };
const release = { id: 'selected-release', draftRevision: 4, graphJson: JSON.stringify(graph) };

async function createWrapper(activeReleaseId?: string, getRelease = jest.fn().mockResolvedValue(activeRelease)) {
    const binding = { releaseId: activeReleaseId, businessVersion: business.version };
    const head = { latestRevision: 5, activeRevision: activeReleaseId ? 4 : null, version: 3 };
    const activateRelease = jest.fn().mockResolvedValue(undefined);
    const wrapper = shallowMount(await wrapTestComponent('sw-approval-flow-release-activation', { sync: true }), {
        props: { release, businessTypes: [business, nextBusiness] },
        global: {
            provide: {
                acl: { can: () => false },
                approvalDesignerService: new ApprovalDesignerService(),
                approvalFlowDesignApiService: { activateRelease },
                repositoryFactory: {
                    create: (entity: string) => ({
                        get: getRelease,
                        search: jest.fn().mockResolvedValue({
                            first: () => (entity === 'approval_flow_binding_head' ? head : binding),
                        }),
                    }),
                },
            },
            stubs: {
                'mt-modal-root': { template: '<div><slot/></div>' },
                'mt-modal': { template: '<div><slot/><slot name="footer"/></div>' },
                'mt-button': { template: '<button><slot/></button>' },
                'sw-approval-flow-version-comparison': await wrapTestComponent('sw-approval-flow-version-comparison', {
                    sync: true,
                }),
                'mt-banner': { template: '<div><slot/></div>' },
                'mt-select': {
                    props: ['options', 'modelValue'],
                    template: `<select :value="modelValue" @change="$emit('update:modelValue', $event.target.value)">
                        <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
                    </select>`,
                },
                'mt-loader': true,
            },
        },
    });
    await flushPromises();
    return { wrapper, activateRelease, getRelease, binding, head };
}

describe('approval release activation', () => {
    it('uses the current counters and the exact business version without switching on open', async () => {
        const { wrapper, activateRelease, getRelease } = await createWrapper('previous-release');
        expect(getRelease).toHaveBeenCalledWith('previous-release', Shopwell.Context.api, expect.anything());
        expect(wrapper.text()).toContain('Manager review → Finance review');
        expect(wrapper.find('router-link-stub').exists()).toBe(false);
        expect(activateRelease).not.toHaveBeenCalled();

        await wrapper.get('[data-testid="activate-approval-release"]').trigger('click');
        await flushPromises();
        expect(activateRelease).toHaveBeenCalledWith('selected-release', {
            businessType: 'payment:transfer',
            businessVersion: '1.0.0',
            expectedRevision: 5,
            expectedVersion: 3,
        });
        expect(wrapper.emitted('activated')).toEqual([['selected-release']]);
    });

    it('shows that the selected release is already active and hides the activation action', async () => {
        const { wrapper, activateRelease } = await createWrapper('selected-release');

        expect(wrapper.text()).toContain('sw-approval-flow.design.alreadyActive');
        expect(wrapper.find('[data-testid="activate-approval-release"]').exists()).toBe(false);
        expect(activateRelease).not.toHaveBeenCalled();
    });

    it('shows the target nodes on first activation', async () => {
        const { wrapper, getRelease, activateRelease } = await createWrapper();
        expect(wrapper.get('h3').text()).toContain('sw-approval-flow.review.firstActivation');
        expect(wrapper.findAll('li')).toHaveLength(graph.nodes.length);
        expect(wrapper.text()).toContain('Finance review');
        expect(getRelease).not.toHaveBeenCalled();
        expect(activateRelease).not.toHaveBeenCalled();
    });

    it('allows switching business versions on the same release', async () => {
        const { wrapper, activateRelease, getRelease } = await createWrapper(release.id);
        await wrapper.get('select').setValue(nextBusiness.key);
        await flushPromises();
        expect(wrapper.text()).toContain('sw-approval-flow.review.businessVersions');
        expect(wrapper.text()).toContain('sw-approval-flow.review.noChanges');
        expect(getRelease).not.toHaveBeenCalled();
        await wrapper.get('[data-testid="activate-approval-release"]').trigger('click');
        expect(activateRelease).toHaveBeenCalledWith(release.id, expect.objectContaining({ businessVersion: '2.0.0' }));
    });

    it('requires a fresh comparison when the active release cannot be read or changes concurrently', async () => {
        const get = jest.fn().mockResolvedValueOnce(null).mockResolvedValue(activeRelease);
        const { wrapper, activateRelease, binding, head } = await createWrapper(activeRelease.id, get);
        expect(wrapper.get('[role="alert"]').text()).toContain('sw-approval-flow.design.bindingLoadError');
        expect(wrapper.find('h3').exists()).toBe(false);
        expect(wrapper.find('[data-testid="activate-approval-release"]').exists()).toBe(false);
        await wrapper.findAll('button').at(-1)!.trigger('click');
        await flushPromises();
        activateRelease.mockRejectedValueOnce({
            response: { data: { errors: [{ code: 'APPROVAL_FLOW__BINDING_VERSION_CONFLICT' }] } },
        });
        await wrapper.get('[data-testid="activate-approval-release"]').trigger('click');
        await flushPromises();
        expect(wrapper.get('[role="alert"]').text()).toContain('sw-approval-flow.design.activationConflict');
        expect(wrapper.find('h3').exists()).toBe(false);
        const newer = structuredClone(previous);
        newer.nodes[1].name = 'Legal review';
        binding.releaseId = 'new-active-release';
        head.activeRevision = 6;
        head.latestRevision = 6;
        head.version = 4;
        get.mockResolvedValue({ id: binding.releaseId, draftRevision: 3, graphJson: JSON.stringify(newer) });
        await wrapper.findAll('button').at(-1)!.trigger('click');
        await flushPromises();
        expect(wrapper.text()).toContain('Legal review → Finance review');
        expect(get).toHaveBeenLastCalledWith(binding.releaseId, Shopwell.Context.api, expect.anything());
        expect(activateRelease).toHaveBeenCalledTimes(1);
        await wrapper.get('[data-testid="activate-approval-release"]').trigger('click');
        expect(activateRelease).toHaveBeenLastCalledWith(
            release.id,
            expect.objectContaining({ expectedRevision: 6, expectedVersion: 4 }),
        );
    });
});
