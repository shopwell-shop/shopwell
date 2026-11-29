/** @sw-package framework */
import { mount } from '@vue/test-utils';
import { ref } from 'vue';

describe('sw-boolean-select', () => {
    it('emits a boolean for each answer and null when cleared', async () => {
        const requiresSeal = ref<boolean | null>(null);
        const wrapper = mount(
            {
                components: { SwBooleanSelect: await wrapTestComponent('sw-boolean-select', { sync: true }) },
                setup: () => ({ requiresSeal }),
                template: '<sw-boolean-select v-model="requiresSeal" label="Requires seal" />',
            },
            { attachTo: document.body },
        );
        expect(requiresSeal.value).toBeNull();

        for (const answer of [true, false]) {
            await wrapper.get('.mt-select input').trigger('click');
            await wrapper.get(`[data-testid="mt-select-option--${answer}"]`).trigger('click');
            expect(requiresSeal.value).toBe(answer);
        }
        await wrapper.get('[data-testid="select-clear-button"]').trigger('click');
        expect(requiresSeal.value).toBeNull();
        wrapper.unmount();
    });
});
