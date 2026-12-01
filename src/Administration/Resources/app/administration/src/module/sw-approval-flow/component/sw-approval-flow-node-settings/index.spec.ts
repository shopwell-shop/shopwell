/** @sw-package framework */
import { shallowMount, type VueWrapper } from '@vue/test-utils';
import { nextTick, reactive } from 'vue';

jest.mock('../../acl', () => ({}));
jest.mock('src/module/sw-organization/acl', () => ({}));

describe('approval node settings', () => {
    beforeAll(async () => {
        await import('../../index');
        await import('src/module/sw-organization');
    });

    it.each([
        [null, { minutes: 15, policy: 'core:notify' }],
        [
            { minutes: 15, policy: 'example:escalate' },
            { minutes: 30, policy: 'example:escalate' },
        ],
    ])('updates the timeout while preserving the node configuration', async (timeout, expected) => {
        const config = { emptyAssignees: 'incident', ...(timeout ? { timeout } : {}) };
        const wrapper = shallowMount(await wrapTestComponent('sw-approval-flow-node-settings', { sync: true }), {
            props: { node: { type: 'core:approval', config }, businessTypes: [] },
            global: {
                provide: {
                    approvalDesignerService: Shopwell.Service('approvalDesignerService'),
                    acl: { can: () => false },
                    repositoryFactory: { create: () => ({}) },
                },
                stubs: {
                    'sw-approval-flow-user-picker': await wrapTestComponent('sw-approval-flow-user-picker', { sync: true }),
                    'mt-select': true,
                    'mt-switch': true,
                    'mt-number-field': {
                        props: ['modelValue'],
                        template: `<input :value="modelValue" type="number" @input="$emit('update:modelValue', $event.target.valueAsNumber)">`,
                    },
                },
            },
        });

        await wrapper.get('input').setValue(expected.minutes);
        expect(wrapper.emitted('update:configuration')).toEqual([[{ ...config, timeout: expected }]]);

        await wrapper.get('input').setValue(0);
        expect(wrapper.emitted('update:configuration')?.[1]).toEqual([{ emptyAssignees: 'incident' }]);
        wrapper.unmount();
    });

    it('keeps plugin sources when toggling the requester or changing fixed reviewers', async () => {
        const plugin = { kind: 'example:manager', version: '2.0.0', options: { depth: 2 } };
        const initiator = { kind: 'core:initiator', version: '1.0.0', options: {} };
        const config = reactive<{ assignees: { kind: string }[] }>({ assignees: [plugin, { kind: 'core:users' }] });
        const node = { type: 'core:approval', config };
        const wrapper = shallowMount(await wrapTestComponent('sw-approval-flow-node-settings', { sync: true }), {
            props: { node, businessTypes: [] },
            global: {
                provide: {
                    approvalDesignerService: Shopwell.Service('approvalDesignerService'),
                    acl: { can: () => true },
                    repositoryFactory: { create: () => ({}) },
                },
                stubs: {
                    'sw-approval-flow-user-picker': await wrapTestComponent('sw-approval-flow-user-picker', { sync: true }),
                    'mt-switch': {
                        props: ['modelValue', 'label'],
                        template: `<input :aria-label="label" type="checkbox" :checked="modelValue" @change="$emit('update:modelValue', $event.target.checked)">`,
                    },
                    'mt-number-field': true,
                    'mt-select': true,
                    'sw-entity-multi-id-select': {
                        template: `<button @click="$emit('update:value', ['finance'])">Finance</button>`,
                    },
                },
            },
        });

        const requester = wrapper.get('input[aria-label="sw-approval-flow.designer.includeInitiator"]');
        const leaders = wrapper.get('input[aria-label="sw-organization.approval.primaryDepartmentLeaders"]');
        await requester.setValue(true);
        expect(wrapper.emitted('update:configuration')?.[0]).toEqual([{ assignees: [plugin, initiator] }]);

        config.assignees = [plugin, initiator];
        await nextTick();
        await wrapper.get('button.sw-approval-flow-designer__reviewers').trigger('click');
        expect(wrapper.emitted('update:configuration')?.[1]).toEqual([
            { assignees: [{ kind: 'core:users', userIds: ['finance'] }, plugin, initiator] },
        ]);

        await requester.setValue(false);
        expect(wrapper.emitted('update:configuration')?.[2]).toEqual([{ assignees: [plugin] }]);

        const older = { kind: 'organization:department-leaders', version: '0.9.0', options: {} };
        const current = { ...older, version: '1.0.0' };
        config.assignees = [older, initiator];
        await nextTick();
        await leaders.setValue(true);
        expect(wrapper.emitted('update:configuration')?.[3]).toEqual([{ assignees: [older, initiator, current] }]);
        config.assignees = [older, initiator, current];
        await nextTick();
        await leaders.setValue(false);
        expect(wrapper.emitted('update:configuration')?.[4]).toEqual([{ assignees: [older, initiator] }]);
        wrapper.unmount();
    });

    /** @characterization */
    it('restores the saved reviewer order and keeps it when the directory returns users alphabetically', async () => {
        const plugin = { kind: 'example:team', version: '1.0.0', options: {} };
        const node = (ids: string[]) => ({
            type: 'core:approval',
            config: {
                policy: { kind: 'example:ordered' },
                assignees: [{ kind: 'core:users', userIds: ids }, plugin],
            },
        });
        const wrapper: VueWrapper = shallowMount(await wrapTestComponent('sw-approval-flow-node-settings', { sync: true }), {
            props: {
                node: node(['zoe', 'anna']),
                reviewerNames: { zoe: 'Zoe', anna: 'Anna' },
                businessTypes: [],
                approvalPolicies: [
                    {
                        key: 'example:ordered@1.0.0',
                        type: 'example:ordered',
                        version: '1.0.0',
                        labelSnippet: 'ordered',
                        ordered: true,
                    },
                ],
            },
            global: {
                provide: {
                    approvalDesignerService: Shopwell.Service('approvalDesignerService'),
                    acl: { can: () => true },
                    repositoryFactory: { create: () => ({}) },
                },
                stubs: {
                    'sw-approval-flow-user-picker': await wrapTestComponent('sw-approval-flow-user-picker', { sync: true }),
                    'sw-entity-multi-id-select': {
                        template: `<button @click="$emit('update:value', ['anna', 'zoe', 'jane'])" />`,
                    },
                    'mt-button': { props: ['disabled'], template: '<button :disabled="disabled"><slot /></button>' },
                    'mt-icon': true,
                    'mt-select': true,
                    'mt-switch': true,
                    'mt-number-field': true,
                },
            },
        });

        expect(wrapper.findAll('ol li span').map((label) => label.text())).toEqual(['Zoe', 'Anna']);
        await wrapper.get('.sw-approval-flow-designer__reviewers').trigger('click');
        expect(wrapper.emitted('update:configuration')?.[0]).toEqual([node(['zoe', 'anna', 'jane']).config]);
        await wrapper.get('li:last-child button:first-of-type').trigger('click');
        expect(wrapper.emitted('update:configuration')?.[1]).toEqual([node(['anna', 'zoe']).config]);
        await wrapper.setProps({ node: node(['anna', 'zoe']), readOnly: true });
        expect(wrapper.findAll('ol li span').map((label) => label.text())).toEqual(['Anna', 'Zoe']);
        expect(wrapper.findAll('ol button').every((button) => button.attributes('disabled') !== undefined)).toBe(true);
        wrapper.unmount();
    });

    it('edits the selected roles and preserves sources owned by other versions', async () => {
        const future = { kind: 'acl:roles', version: '2.0.0', options: { scope: 'team' } };
        const current = { kind: 'acl:roles', version: '1.0.0', options: { roleIds: ['finance'] } };
        const initiator = { kind: 'core:initiator', version: '1.0.0', options: {} };
        const config = reactive({ assignees: [future, initiator, current] });
        const node = { type: 'core:approval', config };
        const can = jest.fn((privilege: string) => ['acl_role:read', 'app:read'].includes(privilege));
        const wrapper = shallowMount(await wrapTestComponent('sw-approval-flow-node-settings', { sync: true }), {
            props: { node, businessTypes: [] },
            global: {
                provide: {
                    approvalDesignerService: Shopwell.Service('approvalDesignerService'),
                    acl: { can },
                    repositoryFactory: { create: (entity: string) => ({ entity }) },
                },
                stubs: {
                    'sw-approval-flow-user-picker': await wrapTestComponent('sw-approval-flow-user-picker', { sync: true }),
                    'mt-select': true,
                    'mt-switch': true,
                    'mt-number-field': true,
                    'sw-entity-multi-id-select': {
                        name: 'sw-entity-multi-id-select',
                        props: ['value', 'disabled', 'repository'],
                        template: `<div>
                            <button :disabled="disabled" @click="$emit('update:value', ['risk'])">Risk</button>
                            <button :disabled="disabled" @click="$emit('update:value', [])">Clear</button>
                        </div>`,
                    },
                },
            },
        });

        const selector = wrapper.getComponent({ name: 'sw-entity-multi-id-select' });
        expect(selector.props()).toMatchObject({ value: ['finance'], disabled: false, repository: { entity: 'acl_role' } });
        const [selectRisk, clear] = selector.findAll('button');
        await selectRisk.trigger('click');
        expect(wrapper.emitted('update:configuration')?.[0]).toEqual([
            { assignees: [future, initiator, { ...current, options: { roleIds: ['risk'] } }] },
        ]);

        await clear.trigger('click');
        expect(wrapper.emitted('update:configuration')?.[1]).toEqual([{ assignees: [future, initiator] }]);
        config.assignees = [current];
        await nextTick();
        await clear.trigger('click');
        expect(wrapper.emitted('update:configuration')?.[2]).toEqual([{ assignees: [{ kind: 'core:users' }] }]);
        wrapper.unmount();
    });
});
