/** @sw-package framework */
import { mount, type VueWrapper } from '@vue/test-utils';
import FormControlRegistry from 'src/app/service/form-control-registry';
import { registerChoiceInputs } from '../../choice-controls';

describe('form choice controls', () => {
    it('keeps the option value through renames, additions and deletions', async () => {
        const initial = { options: [{ value: 'rail', label: 'Train' }] };
        const wrapper: VueWrapper = mount(await wrapTestComponent('sw-form-design-choice-settings', { sync: true }), {
            props: { modelValue: initial },
            global: {
                stubs: {
                    'mt-text-field': {
                        props: ['modelValue'],
                        template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
                    },
                    'mt-button': { template: '<button><slot/></button>' },
                    'mt-icon': true,
                },
            },
        });
        await wrapper.get('input').setValue('Rail travel');
        const renamed = { options: [{ value: 'rail', label: 'Rail travel' }] };
        expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([renamed]);
        expect(initial.options[0].label).toBe('Train');
        await wrapper.setProps({ modelValue: renamed });
        await wrapper.get('section > button').trigger('click');
        const added = wrapper.emitted<[typeof initial]>('update:modelValue')?.[1][0];
        expect(added?.options[0]).toEqual(renamed.options[0]);
        expect(added?.options[1].value).toMatch(/^[0-9a-f]{32}$/);
        await wrapper.setProps({ referencedAnswers: ['rail'] });
        const remove = wrapper.get('.sw-form-design-choice-settings__option button');
        expect(remove.attributes('disabled')).toBeDefined();
        await wrapper.setProps({ referencedAnswers: [] });
        await remove.trigger('click');
        expect(wrapper.emitted('update:modelValue')?.[2]).toEqual([{ options: [] }]);
    });

    it('offers frozen labels and submits the selected values through the shared input registry', () => {
        const controls = new FormControlRegistry();
        registerChoiceInputs(controls);
        const settings = { options: [{ label: 'Train', value: 'rail' }] };
        const single = controls.getInput({ 'x-shopwell-control': 'singleChoice', 'x-shopwell-settings': settings });
        expect(single).toEqual({ component: 'mt-select', props: settings });
        const multiple = controls.getInput({ 'x-shopwell-control': 'multiChoice', 'x-shopwell-settings': settings });
        expect(multiple?.props).toEqual({ ...settings, enableMultiSelection: true });
        expect(multiple?.normalize?.([])).toBeUndefined();
        expect(multiple?.normalize?.(['rail'])).toEqual(['rail']);
    });
});
