/** @sw-package framework */
import { shallowMount, type VueWrapper } from '@vue/test-utils';

describe('form canvas field', () => {
    it('exposes nearby actions only for the selected field and keeps selection keyboard accessible', async () => {
        const wrapper: VueWrapper = shallowMount(await wrapTestComponent('sw-form-design-field', { sync: true }), {
            props: {
                field: { key: 'cost', kind: 'integer', label: 'Cost', required: true },
                type: 'integer',
                dragGroup: 'form-test',
                selected: false,
                actions: ['earlier', 'remove'],
            },
            global: {
                directives: { draggable: {} },
                stubs: {
                    'mt-text-field': true,
                    'mt-icon': true,
                    'mt-button': { template: '<button><slot/></button>' },
                },
            },
        });

        expect(wrapper.find('.sw-form-design-editor__field-tools').exists()).toBe(false);
        await wrapper.get('button[aria-label="Cost"]').trigger('click');
        expect(wrapper.emitted('select')).toHaveLength(1);

        await wrapper.setProps({ selected: true });
        await wrapper.get('button[aria-label="sw-form-design.actions.earlier"]').trigger('click');
        expect(wrapper.emitted('arrange')).toEqual([['earlier']]);

        await wrapper.setProps({ actions: [] });
        expect(wrapper.find('.sw-form-design-editor__field-tools').exists()).toBe(false);
    });
});
