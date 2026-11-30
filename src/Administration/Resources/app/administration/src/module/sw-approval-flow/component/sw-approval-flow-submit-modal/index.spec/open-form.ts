/** @sw-package framework */
import { flushPromises, mount } from '@vue/test-utils';
import FormControlRegistry, { type PublishedSchema } from 'src/app/service/form-control-registry';

import { registerChoiceInputs } from 'src/module/sw-form-design/choice-controls';

import { registerLineItems } from 'src/module/sw-form-design/line-items';
import type ApprovalFlowApiService from '../../../service/approval-flow.api.service';

type SaveDraft = ApprovalFlowApiService['saveDraft'];

/** @private */
export const entry = { type: 'form:leave', version: '2.0.0', label: 'Leave', labelSnippet: '' };
/** @private */
export const schema: PublishedSchema = {
    properties: { reason: { type: 'string', title: 'Reason' }, paid: { type: 'boolean', title: 'Paid' } },
    required: ['reason', 'paid'],
};

/** @private */
export async function openForm(publishedSchema = schema, entries = [entry], sourceId?: string, draftId?: string) {
    const service = {
        saveDraft: jest.fn<ReturnType<SaveDraft>, Parameters<SaveDraft>>().mockResolvedValue({ revision: 1 }),
        resumeDraft: jest.fn().mockResolvedValue({
            entry,
            schema: publishedSchema,
            bindingId: 'binding',
            values: { reason: 'Partial' },
            title: 'September leave',
            revision: 3,
        }),
        resubmissionForm: jest.fn().mockResolvedValue({
            bindingId: 'current-binding',
            entry,
            schema: publishedSchema,
            values: { reason: 'Original', paid: false },
        }),
        availableForms: jest.fn().mockResolvedValue(entries),
        activeForm: jest.fn().mockResolvedValue({ bindingId: 'binding', schema: publishedSchema }),
        submitForm: jest.fn().mockResolvedValue({ requestId: 'request' }),
    };
    const controls = new FormControlRegistry();
    registerChoiceInputs(controls);
    registerLineItems(controls);
    const push = jest.fn();
    const wrapper = mount(await wrapTestComponent('sw-approval-flow-submit-modal', { sync: true }), {
        props: { sourceId, draftId },
        global: {
            provide: { approvalFlowApiService: service, formControlRegistry: controls },
            mocks: { $route: { name: 'sw.approval.flow.todo' }, $router: { push } },
            stubs: {
                'sw-boolean-select': await wrapTestComponent('sw-boolean-select', { sync: true }),
                'mt-modal-root': { template: '<div><slot/></div>' },
                'mt-modal': { template: '<div role="dialog"><slot/><footer><slot name="footer"/></footer></div>' },
                'mt-select': {
                    props: ['options', 'modelValue', 'label'],
                    template: `<select :aria-label="label" :value="modelValue ?? ''" @change="$emit('update:modelValue', options.find(option => String(option.value) === $event.target.value)?.value ?? null)">
                        <option value=""></option>
                        <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
                    </select>`,
                },
                'mt-button': { template: '<button><slot/></button>' },
                'mt-banner': { template: '<aside><slot/></aside>' },
                'mt-loader': true,
                'mt-empty-state': true,
                'mt-text-field': {
                    props: ['label', 'modelValue'],
                    template:
                        '<input :value="modelValue" :aria-label="label" @input="$emit(\'update:modelValue\', $event.target.value)" />',
                },
                'mt-checkbox': true,
                'mt-icon': true,
                'sw-form-design-line-items-input': await wrapTestComponent('sw-form-design-line-items-input', {
                    sync: true,
                }),
            },
        },
    });
    await flushPromises();
    return { wrapper, service, push };
}
