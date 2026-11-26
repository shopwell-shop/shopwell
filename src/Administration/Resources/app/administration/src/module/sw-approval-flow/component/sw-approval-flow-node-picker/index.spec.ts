/** @sw-package framework */
import { shallowMount } from '@vue/test-utils';
import type { ApprovalNodePickerOption } from './index';

const approval: ApprovalNodePickerOption = {
    value: 'core:approval',
    label: 'Approval',
    icon: 'regular-check-circle',
    groupSnippet: 'test.steps',
};

const condition: ApprovalNodePickerOption = {
    value: 'example:condition',
    label: 'Conditional branch',
    icon: 'regular-sitemap',
    groupSnippet: 'test.branches',
};

async function createWrapper(options: ApprovalNodePickerOption[]) {
    return shallowMount(await wrapTestComponent('sw-approval-flow-node-picker', { sync: true }), {
        props: { options },
        global: {
            stubs: {
                'mt-button': { template: '<button><slot /></button>' },
                'mt-icon': true,
                'mt-search': {
                    props: ['modelValue', 'size'],
                    template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
                },
            },
        },
    });
}

describe('approval flow node picker', () => {
    it('presents a small catalog without search and selects in one click', async () => {
        const wrapper = await createWrapper([approval]);

        expect(wrapper.find('input').exists()).toBe(false);
        expect(wrapper.find('h4').exists()).toBe(false);
        await wrapper.get('[data-node-option="core:approval"]').trigger('click');

        expect(wrapper.emitted('select')).toEqual([['core:approval']]);
        wrapper.unmount();
    });

    it('groups a longer catalog and filters by node or group name', async () => {
        const extra = Array.from({ length: 6 }, (_, index) => ({ ...approval, value: `example:step-${index}` }));
        const wrapper = await createWrapper([approval, ...extra, condition]);

        expect(wrapper.findAll('h4').map((heading) => heading.text())).toEqual(['test.steps', 'test.branches']);
        const search = wrapper.get('input');
        await search.setValue('  conditional  ');
        expect(wrapper.findAll('[data-node-option]').map((option) => option.text())).toEqual(['Conditional branch']);
        await search.setValue('test.branches');
        expect(wrapper.findAll('[data-node-option]')).toHaveLength(1);
        await search.setValue('missing node');
        expect(wrapper.get('[role="status"]').text()).toBe('sw-approval-flow.designer.noMatchingNodes');

        wrapper.unmount();
    });
});
