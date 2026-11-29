/** @sw-package framework */
import { flushPromises, shallowMount, type VueWrapper } from '@vue/test-utils';
import ApprovalDesignerService from '../../designer/approval-designer.service';
import FormControlRegistry from 'src/app/service/form-control-registry';
import type { ConditionBranch } from '../../designer/approval-condition.extension';

const branches: ConditionBranch[] = [
    { id: 'ordinary', label: 'Ordinary', groups: [[{ field: 'quantity', operator: '=', value: 1 }]] },
    {
        id: 'large',
        label: 'Large',
        groups: [[{ field: 'cost', operator: '>=', value: 1250, currencyField: 'unit', currency: 'CNY' }]],
    },
];
const node = { id: 'route', type: 'core:condition', config: { branches } };
const formSchema = JSON.stringify({
    properties: {
        quantity: { type: 'integer', 'x-shopwell-condition': { operators: ['='] } },
        cost: { type: 'integer', 'x-shopwell-condition': { operators: ['>='], currencyField: 'unit' } },
        confidential: { type: 'string' },
    },
});

async function mountSettings(readOnly = false): Promise<VueWrapper> {
    return shallowMount(await wrapTestComponent('sw-approval-flow-condition-settings', { sync: true }), {
        attachTo: document.body,
        props: {
            node,
            readOnly,
            businessType: 'purchasing:order',
            formSchemaRef: 'order',
            businessTypes: [{ type: 'purchasing:order', formSchemaId: 'order', formSchema }],
        },
        global: {
            provide: {
                approvalDesignerService: new ApprovalDesignerService(),
                formControlRegistry: new FormControlRegistry(),
            },
            stubs: {
                'sw-boolean-select': await wrapTestComponent('sw-boolean-select', { sync: true }),
                'mt-text-field': {
                    inheritAttrs: false,
                    props: ['modelValue', 'disabled', 'label'],
                    template:
                        '<input :aria-label="label" :disabled="disabled" :value="modelValue" @input="$emit(\'update:model-value\', $event.target.value)">',
                },
                'mt-select': {
                    inheritAttrs: false,
                    props: [
                        'modelValue',
                        'enableMultiSelection',
                        'error',
                        'options',
                        'label',
                        'disabled',
                    ],
                    template:
                        '<select :multiple="enableMultiSelection" :data-error="error?.detail" :aria-label="label" :disabled="disabled" :value="modelValue" @change="$emit(\'update:model-value\', enableMultiSelection ? Array.from($event.target.selectedOptions, option => option.value) : options.find(option => String(option.value) === $event.target.value)?.value)"><option v-for="option in options" :value="option.value">{{ option.label }}</option></select>',
                },
                'mt-datepicker': {
                    inheritAttrs: false,
                    props: ['modelValue', 'timeZone', 'disabled'],
                    template:
                        '<input type="date" :value="modelValue" :data-zone="timeZone" :disabled="disabled" @input="$emit(\'update:model-value\', $event.target.value ? $event.target.value + \'T00:00:00.000Z\' : null)">',
                },
                'mt-button': { template: '<button><slot /></button>' },
                'mt-number-field': {
                    inheritAttrs: false,
                    props: ['modelValue', 'numberType'],
                    template:
                        '<input type="number" :data-number-type="numberType" :value="modelValue" @input="$emit(\'update:model-value\', $event.target.valueAsNumber)">',
                },
            },
        },
    });
}

describe('approval condition settings', () => {
    it('selects fields from the business form and opens branch ordering without changing the draft', async () => {
        const wrapper = await mountSettings();
        const field = wrapper.get('[aria-label="sw-approval-flow.condition.field"]');
        expect(field.findAll('option').map((option) => option.element.value)).toEqual(['quantity', 'cost', 'confidential']);
        await wrapper.get('select').setValue('large');
        await wrapper
            .findAll('button')
            .find((button) => button.text() === 'sw-approval-flow.condition.orderBranches')!
            .trigger('click');
        expect(wrapper.emitted('open-dialog')).toEqual([['approval:order-condition-branches', { conditionId: node.id }]]);
        expect(wrapper.emitted('update:configuration')).toBeUndefined();
        const amount = wrapper.get<HTMLInputElement>('[aria-label="sw-approval-flow.condition.amount"]');
        expect(amount.element.value).toBe('12.50');
        await amount.setValue('12.51');
        expect(wrapper.emitted('update:configuration')?.at(-1)).toEqual([
            {
                branches: [
                    branches[0],
                    {
                        ...branches[1],
                        groups: [[{ ...branches[1].groups[0][0], value: 1251 }]],
                    },
                ],
            },
        ]);
        wrapper.unmount();
    });

    it('edits a fractional threshold from the selected form without a currency', async () => {
        const wrapper = await mountSettings();
        const branch = { ...branches[0], groups: [[{ field: 'days', operator: '>=', value: 2.5 }]] };
        await wrapper.setProps({
            node: { ...node, config: { branches: [branch] } },
            businessTypes: [
                {
                    type: 'purchasing:order',
                    formSchemaId: 'order',
                    formSchema: JSON.stringify({ properties: { days: { type: 'number', title: 'Days' } } }),
                },
            ],
        });
        const field = wrapper.get('[aria-label="sw-approval-flow.condition.field"]');
        expect(field.get('option').text()).toBe('Days');
        expect(field.attributes('data-error')).toBeUndefined();
        const number = wrapper.get('input[type="number"]');
        expect(number.attributes('data-number-type')).toBe('float');
        await number.setValue('-0.25');
        expect(wrapper.emitted('update:configuration')?.at(-1)).toEqual([
            { branches: [{ ...branch, groups: [[{ field: 'days', operator: '>=', value: -0.25 }]] }] },
        ]);
        wrapper.unmount();
    });

    it('writes a negative boolean condition as false', async () => {
        const wrapper = await mountSettings();
        const branch = { ...branches[0], groups: [[{ field: 'seal', operator: '=' }]] };
        await wrapper.setProps({
            node: { ...node, config: { branches: [branch] } },
            businessTypes: [
                {
                    type: 'purchasing:order',
                    formSchemaId: 'order',
                    formSchema: JSON.stringify({ properties: { seal: { type: 'boolean', title: 'Seal' } } }),
                },
            ],
        });
        expect(wrapper.find('[aria-label="sw-approval-flow.condition.operator"]').exists()).toBe(true);
        await wrapper.get('select[aria-label="sw-approval-flow.condition.value"]').setValue('false');
        expect(wrapper.emitted('update:configuration')?.at(-1)).toEqual([
            { branches: [{ ...branch, groups: [[{ field: 'seal', operator: '=', value: false }]] }] },
        ]);
        wrapper.unmount();
    });

    it('drops the previous answer and hides its input when switching to a presence test', async () => {
        const wrapper = await mountSettings();
        const branch = { ...branches[0], groups: [[{ field: 'seal', operator: '=', value: false }]] };
        await wrapper.setProps({
            node: { ...node, config: { branches: [branch] } },
            businessTypes: [
                {
                    type: 'purchasing:order',
                    formSchemaId: 'order',
                    formSchema: '{"properties":{"seal":{"type":"boolean"}}}',
                },
            ],
        });
        await wrapper.get('[aria-label="sw-approval-flow.condition.operator"]').setValue('notFilled');
        const config = { branches: [{ ...branch, groups: [[{ field: 'seal', operator: 'notFilled' }]] }] };
        expect(wrapper.emitted('update:configuration')?.at(-1)).toEqual([config]);
        await wrapper.setProps({ node: { ...node, config } });
        expect(wrapper.find('[aria-label="sw-approval-flow.condition.value"]').exists()).toBe(false);
        wrapper.unmount();
    });

    it('saves and clears a calendar day using the date input from the published form', async () => {
        const wrapper = await mountSettings();
        const branch = { ...branches[0], groups: [[{ field: 'departure', operator: 'before', value: '2028-02-29' }]] };
        await wrapper.setProps({
            node: { ...node, config: { branches: [branch] } },
            businessTypes: [
                {
                    type: 'purchasing:order',
                    formSchemaId: 'order',
                    formSchema: JSON.stringify({ properties: { departure: { type: 'string', format: 'date' } } }),
                },
            ],
        });
        const operators = wrapper.get('[aria-label="sw-approval-flow.condition.operator"]');
        expect(operators.findAll('option').map((option) => option.element.value)).toEqual([
            'before',
            'on',
            'after',
            'filled',
            'notFilled',
        ]);
        const input = wrapper.get<HTMLInputElement>('input[type="date"]');
        expect(input.attributes('data-zone')).toBe('UTC');
        expect(input.element.value).toBe('2028-02-29');
        await input.setValue('2028-03-01');
        expect(wrapper.emitted('update:configuration')?.at(-1)).toEqual([
            { branches: [{ ...branch, groups: [[{ field: 'departure', operator: 'before', value: '2028-03-01' }]] }] },
        ]);
        await input.setValue('');
        expect(wrapper.emitted('update:configuration')?.at(-1)).toEqual([
            { branches: [{ ...branch, groups: [[{ field: 'departure', operator: 'before', value: undefined }]] }] },
        ]);
        wrapper.unmount();
    });

    it('repairs a removed option using the labels and IDs of the pinned form', async () => {
        const wrapper = await mountSettings();
        await wrapper.setProps({
            node: {
                ...node,
                config: {
                    branches: [{ ...branches[0], groups: [[{ field: 'mode', operator: 'selected', value: 'removed' }]] }],
                },
            },
            businessTypes: [
                {
                    type: 'purchasing:order',
                    formSchemaId: 'order',
                    formSchema: JSON.stringify({
                        properties: {
                            mode: {
                                title: 'Transport',
                                type: 'array',
                                items: { type: 'string', oneOf: [{ const: 'rail', title: 'Train' }] },
                            },
                        },
                    }),
                },
            ],
        });
        const value = wrapper.get('[aria-label="sw-approval-flow.condition.value"]');
        expect(value.attributes('data-error')).toContain('optionUnavailable');
        expect(value.get('option').text()).toBe('Train');
        await value.setValue('rail');
        const config = wrapper.emitted('update:configuration')?.at(-1)?.[0];
        expect(config).toEqual({
            branches: [{ ...branches[0], groups: [[{ field: 'mode', operator: 'selected', value: 'rail' }]] }],
        });
        await wrapper.setProps({ node: { ...node, config } });
        expect(value.attributes('data-error')).toBeUndefined();
        wrapper.unmount();
    });

    it('edits several choices and preserves them when switching between any and all', async () => {
        const wrapper = await mountSettings();
        const options = [
            { const: 'rail', title: 'Train' },
            { const: 'air', title: 'Plane' },
        ];
        const branch = { ...branches[0], groups: [[{ field: 'mode', operator: 'selected', value: 'rail' }]] };
        await wrapper.setProps({
            node: { ...node, config: { branches: [branch] } },
            businessTypes: [
                {
                    type: 'purchasing:order',
                    formSchemaId: 'order',
                    formSchema: JSON.stringify({
                        properties: { mode: { type: 'array', items: { type: 'string', oneOf: options } } },
                    }),
                },
            ],
        });
        const operator = wrapper.get('select[aria-label="sw-approval-flow.condition.operator"]');
        const selection = wrapper.get('select[aria-label="sw-approval-flow.condition.value"]');
        async function applyChange(name: string, value?: string[]) {
            const config = wrapper.emitted('update:configuration')?.at(-1)?.[0];
            expect(config).toEqual({ branches: [{ ...branch, groups: [[{ field: 'mode', operator: name, value }]] }] });
            await wrapper.setProps({ node: { ...node, config } });
        }
        await operator.setValue('containsAny');
        await applyChange('containsAny', ['rail']);
        expect(selection.attributes('multiple')).toBeDefined();
        await selection.setValue(['rail', 'air']);
        await applyChange('containsAny', ['rail', 'air']);
        await operator.setValue('containsAll');
        await applyChange('containsAll', ['rail', 'air']);
        await operator.setValue('selected');
        await applyChange('selected');
        expect(selection.attributes('multiple')).toBeUndefined();
        wrapper.unmount();
    });

    it('keeps the branch being edited when a different branch becomes first', async () => {
        const wrapper = await mountSettings();
        await wrapper
            .findAll('button')
            .find((button) => button.text() === 'sw-approval-flow.condition.orderBranches')!
            .trigger('click');
        await wrapper.setProps({ node: { ...node, config: { branches: [...branches].reverse() } } });
        expect(wrapper.get<HTMLSelectElement>('select').element.value).toBe('ordinary');
        wrapper.unmount();
    });

    it('locates an incompatible field in its branch and clears the error when the rule is repaired', async () => {
        const wrapper = await mountSettings();
        await wrapper.setProps({
            businessTypes: [
                {
                    type: 'purchasing:order',
                    formSchemaId: 'order',
                    formSchema: JSON.stringify({
                        properties: { quantity: { type: 'integer', 'x-shopwell-condition': { operators: ['='] } } },
                    }),
                },
            ],
            settingsFocus: { path: '/branches/1/groups/0/0' },
        });
        await flushPromises();
        const row = wrapper.get('[data-condition-row="0-0"]');
        expect(document.activeElement).toBe(row.element);
        expect(wrapper.get<HTMLSelectElement>('select').element.value).toBe('large');
        const field = row.get('[aria-label="sw-approval-flow.condition.field"]');
        expect(field.attributes('data-error')).toContain('cost');
        await field.setValue('quantity');
        const config = wrapper.emitted('update:configuration')?.at(-1)?.[0];
        await wrapper.setProps({ node: { ...node, config } });
        expect(row.get('select').attributes('data-error')).toBeUndefined();
        wrapper.unmount();
    });

    it('opens the branch action before changing the draft and selects the new branch after confirmation', async () => {
        const wrapper = await mountSettings();
        await wrapper
            .findAll('button')
            .find((button) => button.text() === 'sw-approval-flow.condition.addBranch')!
            .trigger('click');
        expect(wrapper.emitted('run-action')).toEqual([['approval:add-condition-branch']]);
        expect(wrapper.emitted('update:configuration')).toBeUndefined();
        const added = { id: 'foreign', label: 'Foreign', groups: [[{}]] };
        await wrapper.setProps({ node: { ...node, config: { branches: [...branches, added] } } });
        expect(wrapper.get<HTMLSelectElement>('select').element.value).toBe(added.id);
        wrapper.unmount();
    });

    it('opens the requested output and hides rule controls for the default branch', async () => {
        const wrapper = await mountSettings();
        await wrapper.setProps({ settingsFocus: { output: 'large' } });
        expect(wrapper.get<HTMLInputElement>('[aria-label="sw-approval-flow.condition.name"]').element.value).toBe('Large');
        await wrapper
            .findAll('button')
            .find((button) => button.text() === 'sw-approval-flow.condition.removeBranch')!
            .trigger('click');
        expect(wrapper.emitted('open-dialog')).toEqual([
            ['approval:remove-condition-branch', { conditionId: node.id, branchId: 'large' }],
        ]);
        expect(wrapper.emitted('update:configuration')).toBeUndefined();
        await wrapper.setProps({ settingsFocus: { output: 'fallback' } });
        expect(wrapper.find('input').exists()).toBe(false);
        expect(wrapper.text()).toContain('sw-approval-flow.condition.fallbackDescription');
        wrapper.unmount();
    });

    it('allows switching branches when viewing a read-only definition', async () => {
        const wrapper = await mountSettings(true);
        await wrapper.get('select').setValue('large');
        expect(wrapper.get<HTMLInputElement>('[aria-label="sw-approval-flow.condition.amount"]').element.disabled).toBe(
            true,
        );
        expect(wrapper.findAll('button')).toHaveLength(0);
        wrapper.unmount();
    });
});
