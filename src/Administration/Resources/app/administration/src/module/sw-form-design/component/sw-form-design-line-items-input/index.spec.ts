/** @sw-package framework */
import { mount, type VueWrapper } from '@vue/test-utils';
import FormControlRegistry from 'src/app/service/form-control-registry';
import { registerLineItems } from '../../line-items';

describe('line item entry totals', () => {
    it('validates a required product from the factors supplied by the employee', () => {
        const registry = new FormControlRegistry();
        registerLineItems(registry);
        const input = registry.getInput({
            'x-shopwell-control': 'lineItems',
            items: {
                properties: { units: { type: 'number' }, rate: { type: 'number' }, cost: { type: 'number', title: 'Cost' } },
                'x-shopwell-columns': ['units', 'rate', 'cost'],
                'x-shopwell-products': { cost: ['units', 'rate'] },
                required: ['cost'],
            },
        });
        expect(input?.getError?.([{ units: 0, rate: 1.25 }])).toBeUndefined();
        expect(input?.getError?.([{ units: 0, cost: 20 }])?.snippet).toBe('sw-form-design.lineItems.missingFactors');
        expect(input?.getError?.([{ units: 1e300, rate: 1e300 }])?.snippet).toBe('sw-form-design.lineItems.invalidProduct');
    });

    it('updates the calculated cell and its total when an operand is changed or cleared', async () => {
        const input = { component: 'mt-number-field' };
        const wrapper: VueWrapper = mount(await wrapTestComponent('sw-form-design-line-items-input', { sync: true }), {
            props: {
                label: 'Purchase',
                columns: [
                    { key: 'pieces', label: 'Pieces', required: false, input },
                    { key: 'rate', label: 'Rate', required: false, input },
                    { key: 'cost', label: 'Cost', required: true, input, productOf: ['pieces', 'rate'], showTotal: true },
                ],
                modelValue: [{ pieces: 0.1, rate: 0.2, cost: 999 }],
            },
            global: {
                stubs: {
                    'mt-text-field': { props: ['modelValue'], template: '<output>{{ modelValue }}</output>' },
                    'sw-form-design-line-items-totals': await wrapTestComponent('sw-form-design-line-items-totals', {
                        sync: true,
                    }),
                    'mt-number-field': true,
                    'mt-button': true,
                    'mt-icon': true,
                },
            },
        });
        expect(wrapper.get('dd').text()).toBe('0.02');
        expect(wrapper.get('output').text()).toBe('0.02');
        await wrapper.setProps({ modelValue: [{ pieces: 0, rate: 0.2 }] });
        expect(wrapper.get('dd').text()).toBe('0');
        await wrapper.setProps({ modelValue: [{ rate: 0.2 }] });
        expect(wrapper.get('output').text()).toBe('');
        expect(wrapper.get('dd').text()).toBe('—');
    });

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
