/** @sw-package framework */
import { shallowMount } from '@vue/test-utils';

describe('approval node timeout settings', () => {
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
                provide: { acl: { can: () => false }, repositoryFactory: { create: () => ({}) } },
                stubs: {
                    'mt-select': true,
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
});
