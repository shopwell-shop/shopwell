/** @sw-package framework */
import { shallowMount } from '@vue/test-utils';
import type { VueWrapper } from '@vue/test-utils';

const node = {
    id: 'amount',
    type: 'payment:transfer-amount',
    typeVersion: '1.0.0',
    config: { currency: 'CNY', threshold: 100005 },
    ports: [],
    position: { x: 0, y: 0 },
    extensions: {},
};

async function createWrapper(readOnly = false): Promise<VueWrapper> {
    return shallowMount(await wrapTestComponent('sw-finance-transfer-amount-settings', { sync: true }), {
        props: { node, readOnly },
        global: {
            stubs: {
                'mt-text-field': {
                    props: ['modelValue', 'label', 'disabled'],
                    template: `<input :value="modelValue" :aria-label="label" :disabled="disabled"
                        @input="$emit('update:model-value', $event.target.value)">`,
                },
            },
        },
    });
}

describe('transfer amount branch settings', () => {
    it('stores exact minor units and keeps incomplete amounts out of the draft configuration', async () => {
        const wrapper = await createWrapper();
        const amount = wrapper.get<HTMLInputElement>('[aria-label="sw-finance.transfer.approvalAmount.threshold"]');
        expect(amount.element.value).toBe('1000.05');

        await amount.setValue('1000.06');
        expect(wrapper.emitted('update:configuration')?.at(-1)).toEqual([{ currency: 'CNY', threshold: 100006 }]);

        await amount.setValue('1000.065');
        expect(wrapper.emitted('update:configuration')?.at(-1)).toEqual([{ currency: 'CNY' }]);
        wrapper.unmount();
    });

    it('clears the threshold when the currency changes and restores saved values on undo', async () => {
        const wrapper = await createWrapper();
        const currency = wrapper.get<HTMLInputElement>('[aria-label="sw-finance.transfer.approvalAmount.currency"]');
        const amount = wrapper.get<HTMLInputElement>('[aria-label="sw-finance.transfer.approvalAmount.threshold"]');
        await currency.setValue('jpy');

        expect(amount.element.value).toBe('');
        expect(wrapper.emitted('update:configuration')?.at(-1)).toEqual([{ currency: 'JPY' }]);

        await wrapper.setProps({ node: { ...node, config: { currency: 'JPY', threshold: 1000 } } });
        expect(amount.element.value).toBe('1000');
        await wrapper.setProps({ node });
        expect(currency.element.value).toBe('CNY');
        expect(amount.element.value).toBe('1000.05');
        wrapper.unmount();
    });

    it('shows published configuration without editable fields in read-only mode', async () => {
        const wrapper = await createWrapper(true);

        expect(wrapper.findAll('input:disabled')).toHaveLength(2);
        wrapper.unmount();
    });
});
