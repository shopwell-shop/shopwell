/** @sw-package framework */
import { shallowMount } from '@vue/test-utils';

describe('approval copy settings', () => {
    it('sets copy recipients without changing field access or exposing voting controls', async () => {
        const fields = [{ field: 'form.amount', access: 'readOnly', required: false }];
        const wrapper = shallowMount(await wrapTestComponent('sw-approval-flow-copy-settings', { sync: true }), {
            props: { node: { type: 'core:copy', config: { recipientIds: [], fields } }, businessTypes: [] },
            global: {
                provide: {
                    acl: { can: () => true },
                    repositoryFactory: { create: () => ({}) },
                },
                stubs: {
                    'sw-approval-flow-user-picker': {
                        template: `<button class="select-user" @click="$emit('update:value', ['finance'])" />`,
                    },
                    'mt-number-field': true,
                    'mt-select': true,
                },
            },
        });

        expect(wrapper.findAll('.select-user')).toHaveLength(1);
        expect(wrapper.find('mt-number-field-stub').exists()).toBe(false);
        expect(wrapper.find('mt-select-stub').exists()).toBe(false);
        await wrapper.get('.select-user').trigger('click');
        expect(wrapper.emitted('update:configuration')).toEqual([[{ recipientIds: ['finance'], fields }]]);
        wrapper.unmount();
    });
});
