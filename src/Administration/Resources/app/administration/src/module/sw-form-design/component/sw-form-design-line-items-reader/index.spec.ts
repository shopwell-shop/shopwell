/** @sw-package framework */
import { mount } from '@vue/test-utils';
import FormControlRegistry from 'src/app/service/form-control-registry';
import { registerLineItems } from '../../line-items';

describe('line item columns', () => {
    it('uses the registered column input and refuses to submit a field with an unavailable renderer', () => {
        const registry = new FormControlRegistry();
        registerLineItems(registry);
        const field = {
            'x-shopwell-control': 'lineItems',
            items: {
                properties: { airport: { 'x-shopwell-control': 'travel:airport', title: 'Destination' } },
                'x-shopwell-columns': ['airport'],
            },
        };
        expect(registry.getInput(field)).toBeUndefined();
        registry.registerInput('travel:airport', () => ({ component: 'travel-airport-select' }));
        expect(registry.getInput(field)?.props?.columns).toEqual([
            { key: 'airport', label: 'Destination', required: false, input: { component: 'travel-airport-select' } },
        ]);
    });

    it('passes the stored value to the registered reader and paginates in submission order', async () => {
        const registry = new FormControlRegistry();
        registerLineItems(registry);
        registry.registerReader('travel:airport', 'airport-name');
        const wrapper = mount(await wrapTestComponent('sw-form-design-line-items-reader', { sync: true }), {
            props: {
                columns: [
                    { key: 'airport', label: 'Airport', control: 'travel:airport' },
                    { key: 'fare', label: 'Fare', total: '150.1' },
                ],
                value: [
                    'HKG',
                    'PVG',
                    'HKG',
                    'PVG',
                    'PVG',
                    'NRT',
                ].map((airport) => ({ airport })),
            },
            global: {
                provide: { formControlRegistry: registry },
                stubs: {
                    'sw-form-design-line-items-totals': await wrapTestComponent('sw-form-design-line-items-totals', {
                        sync: true,
                    }),
                    'airport-name': { props: ['value'], template: '<strong>{{ value }}</strong>' },
                    'mt-data-table': {
                        props: ['dataSource'],
                        template:
                            '<div><slot v-for="row in dataSource" name="column-cell_airport" :data="row"/><button @click="$emit(\'pagination-current-page-change\', 2)"/></div>',
                    },
                },
            },
        });
        expect(wrapper.findAll('strong').map((cell) => cell.text())).toEqual([
            'HKG',
            'PVG',
            'HKG',
            'PVG',
            'PVG',
        ]);
        await wrapper.get('button').trigger('click');
        expect(wrapper.get('strong').text()).toBe('NRT');
        expect(wrapper.get('dd').text()).toBe('150.1');
    });
});
