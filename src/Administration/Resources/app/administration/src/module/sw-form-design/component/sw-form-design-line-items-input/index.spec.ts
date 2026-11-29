/** @sw-package framework */
import { mount, type VueWrapper } from '@vue/test-utils';

describe('line item entry totals', () => {
    it('sums answered cells in configured columns as rows change', async () => {
        const wrapper: VueWrapper = mount(await wrapTestComponent('sw-form-design-line-items-input', { sync: true }), {
            props: {
                label: 'Travel expenses',
                columns: ['fare', 'distance'].map((key) => ({
                    key,
                    label: key,
                    required: false,
                    input: { component: 'mt-number-field' },
                    showTotal: key === 'fare',
                })),
                modelValue: [{ distance: 20 }],
            },
            global: {
                stubs: {
                    'sw-form-design-line-items-totals': await wrapTestComponent('sw-form-design-line-items-totals', {
                        sync: true,
                    }),
                    'mt-number-field': true,
                    'mt-button': true,
                    'mt-icon': true,
                },
            },
        });
        expect(wrapper.findAll('dd').map((value) => value.text())).toEqual(['—']);
        await wrapper.setProps({ modelValue: [{ fare: 0 }] });
        expect(wrapper.get('dd').text()).toBe('0');
        await wrapper.setProps({ modelValue: [{ fare: 0.1 }, { fare: 0.2 }] });
        expect(wrapper.get('dd').text()).toBe('0.3');
        await wrapper.setProps({ modelValue: [{ fare: Number.MAX_VALUE }, { fare: 0.1 }, { fare: -Number.MAX_VALUE }] });
        expect(wrapper.get('dd').text()).toBe('0.1');
        await wrapper.setProps({ modelValue: [] });
        expect(wrapper.get('dd').text()).toBe('—');
    });
});
