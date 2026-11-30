/** @sw-package framework */
import { flushPromises, mount } from '@vue/test-utils';
import FormControlRegistry, { type PublishedSchema } from 'src/app/service/form-control-registry';

import { registerChoiceInputs } from 'src/module/sw-form-design/choice-controls';

import { registerLineItems } from 'src/module/sw-form-design/line-items';
import type ApprovalFlowApiService from '../../service/approval-flow.api.service';

type SaveDraft = ApprovalFlowApiService['saveDraft'];

const entry = { type: 'form:leave', version: '2.0.0', label: 'Leave', labelSnippet: '' };
const schema: PublishedSchema = {
    properties: { reason: { type: 'string', title: 'Reason' }, paid: { type: 'boolean', title: 'Paid' } },
    required: ['reason', 'paid'],
};

async function openForm(publishedSchema = schema, entries = [entry], sourceId?: string, draftId?: string) {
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

describe('employee form submission', () => {
    it('saves unfinished answers on a withdrawn application without submitting it', async () => {
        const { wrapper, service, push } = await openForm(schema, [entry], 'withdrawn');
        await wrapper.get('input').setValue('');
        await wrapper.get('[data-testid="save-draft"]').trigger('click');
        await flushPromises();
        expect(service.saveDraft).toHaveBeenCalledWith(entry, expect.any(String), {
            bindingId: 'current-binding',
            values: { paid: false },
            draftRevision: 0,
        });
        expect(service.submitForm).not.toHaveBeenCalled();
        expect(push).toHaveBeenCalledWith({ name: 'sw.approval.flow.drafts' });
    });

    it('retries an unconfirmed save with the same answers before allowing submission', async () => {
        const { wrapper, service } = await openForm();
        service.saveDraft.mockRejectedValueOnce(new Error('Connection lost'));
        await wrapper.get('input').setValue('Partial');
        const save = wrapper.get('[data-testid="save-draft"]');
        await save.trigger('click');
        await flushPromises();
        expect(wrapper.get('input').attributes('disabled')).toBeDefined();
        expect(wrapper.get('[data-testid="submit-application"]').attributes('disabled')).toBeDefined();
        await save.trigger('click');
        expect(service.saveDraft.mock.calls[1]).toEqual(service.saveDraft.mock.calls[0]);
        expect(wrapper.emitted('saved')).toHaveLength(1);
    });

    it('submits the saved draft with its own identity and last read revision', async () => {
        const { wrapper, service } = await openForm(schema, [entry], undefined, 'my-draft');
        expect(wrapper.get('[role="dialog"]').attributes('title')).toBe('September leave');
        expect(service.availableForms).not.toHaveBeenCalled();
        expect(wrapper.get('input').element.value).toBe('Partial');
        await wrapper.get('select').setValue('false');
        await wrapper.get('[data-testid="submit-application"]').trigger('click');
        expect(service.submitForm).toHaveBeenCalledWith(entry, 'my-draft', {
            bindingId: 'binding',
            values: { reason: 'Partial', paid: false },
            draftRevision: 3,
        });
    });

    it('closes without submitting when the applicant cancels', async () => {
        const { wrapper, service } = await openForm();
        await wrapper.get('footer button:first-child').trigger('click');
        expect(wrapper.emitted('close')).toHaveLength(1);
        expect(service.submitForm).not.toHaveBeenCalled();
    });

    it('keeps the answers when closing the confirmation and only discards on an explicit choice', async () => {
        const { wrapper, service } = await openForm();
        await wrapper.get('input').setValue('Annual leave');
        await wrapper.get('footer button:first-child').trigger('click');
        expect(wrapper.findAll('[role="dialog"]')).toHaveLength(1);
        expect(wrapper.emitted('close')).toBeUndefined();
        await wrapper.get('.sw-approval-flow-submit__footer--confirm button:nth-child(2)').trigger('click');
        expect(wrapper.get('input').element.value).toBe('Annual leave');
        await wrapper.get('footer button:first-child').trigger('click');
        await wrapper.get('.sw-approval-flow-submit__footer--confirm button:first-child').trigger('click');
        expect(wrapper.emitted('close')).toHaveLength(1);
        expect(service.saveDraft).not.toHaveBeenCalled();
        expect(service.submitForm).not.toHaveBeenCalled();
    });

    it.each([
        [undefined, undefined, ''],
        ['withdrawn', undefined, 'Original'],
        [undefined, 'my-draft', 'Partial'],
    ])('closes directly when the original answers have been restored (%s, %s)', async (sourceId, draftId, original) => {
        const { wrapper } = await openForm(schema, [entry], sourceId, draftId);
        await wrapper.get('input').setValue('Changed');
        await wrapper.get('input').setValue(original);
        await wrapper.get('footer button:first-child').trigger('click');
        expect(wrapper.emitted('close')).toHaveLength(1);
    });

    it('saves incomplete edits from the confirmation under the original draft revision', async () => {
        const { wrapper, service } = await openForm(schema, [entry], undefined, 'my-draft');
        await wrapper.get('input').setValue('Edited');
        await wrapper.get('footer button:first-child').trigger('click');
        await wrapper.get('.sw-approval-flow-submit__footer--confirm button:last-child').trigger('click');
        await flushPromises();
        expect(service.saveDraft).toHaveBeenCalledWith(entry, 'my-draft', {
            bindingId: 'binding',
            values: { reason: 'Edited' },
            draftRevision: 3,
        });
        expect(wrapper.emitted('saved')).toHaveLength(1);
        expect(wrapper.emitted('close')).toHaveLength(1);
        expect(service.submitForm).not.toHaveBeenCalled();
    });

    it('restores the form with its answers and the error when saving on close fails', async () => {
        const { wrapper, service } = await openForm();
        service.saveDraft.mockRejectedValueOnce({ isAxiosError: true, response: { status: 422 } });
        await wrapper.get('input').setValue('Incomplete');
        await wrapper.get('footer button:first-child').trigger('click');
        await wrapper.get('.sw-approval-flow-submit__footer--confirm button:last-child').trigger('click');
        await flushPromises();
        expect(wrapper.get('[role="alert"]').text()).toContain('draftSaveError');
        expect(wrapper.get('input').element.value).toBe('Incomplete');
        expect(wrapper.get('input').attributes('disabled')).toBeUndefined();
        expect(wrapper.emitted('close')).toBeUndefined();
    });

    it('opens a withdrawn form for editing and submits fresh answers under the current binding', async () => {
        const { wrapper, service } = await openForm(schema, [entry], 'withdrawn');
        expect(wrapper.get('[role="dialog"]').attributes('width')).toBe('m');
        expect(service.resubmissionForm).toHaveBeenCalledWith('withdrawn');
        expect(service.availableForms).not.toHaveBeenCalled();
        expect(wrapper.get('input').element.value).toBe('Original');
        expect(wrapper.get('select').element.value).toBe('false');
        await wrapper.get('input').setValue('Updated');
        await wrapper.get('[data-testid="submit-application"]').trigger('click');
        expect(service.submitForm).toHaveBeenCalledWith(entry, expect.any(String), {
            bindingId: 'current-binding',
            values: {
                reason: 'Updated',
                paid: false,
            },
            draftRevision: 0,
        });
        expect(service.submitForm.mock.calls[0]).not.toContain('withdrawn');
    });

    it('requires published fields and retries an unconfirmed submission with its original id and values', async () => {
        const { wrapper, service, push } = await openForm();
        const submit = wrapper.get('[data-testid="submit-application"]');
        await submit.trigger('click');
        expect(service.submitForm).not.toHaveBeenCalled();
        expect(wrapper.get('[role="alert"]').text()).toContain('Reason');

        service.submitForm.mockRejectedValueOnce(new Error('Connection lost'));
        await wrapper.get('input').setValue('Annual leave');
        await submit.trigger('click');
        expect(service.submitForm).not.toHaveBeenCalled();
        expect(wrapper.get('[role="alert"]').text()).toContain('Paid');
        await wrapper.get('select[aria-label="Paid"]').setValue('false');
        await submit.trigger('click');
        await flushPromises();
        expect(wrapper.get('input').attributes('disabled')).toBeDefined();
        await submit.trigger('click');
        await flushPromises();

        const first: unknown = service.submitForm.mock.calls[0];
        expect(first).toEqual([
            entry,
            expect.any(String),
            { bindingId: 'binding', values: { reason: 'Annual leave', paid: false }, draftRevision: 0 },
        ]);
        expect(service.submitForm.mock.calls[1]).toEqual(first);
        expect(push).toHaveBeenCalledWith({
            name: 'sw.approval.flow.detail',
            params: { id: 'request' },
            query: { view: 'started' },
        });
    });

    it('checks each required cell, removes rows and sends the remaining expense lines in order', async () => {
        const { wrapper, service } = await openForm({
            properties: {
                expenses: {
                    type: 'array',
                    title: 'Expenses',
                    'x-shopwell-control': 'lineItems',
                    items: {
                        properties: { purpose: { title: 'Purpose', type: 'string' } },
                        required: ['purpose'],
                        'x-shopwell-columns': ['purpose'],
                    },
                },
            },
        });
        expect(wrapper.get('[role="dialog"]').attributes('width')).toBe('l');
        const add = wrapper.get('.sw-form-design-line-items-input > button');
        const submit = wrapper.get('[data-testid="submit-application"]');
        await add.trigger('click');
        await wrapper.get('fieldset input').setValue('Train');
        await add.trigger('click');
        await submit.trigger('click');
        expect(service.submitForm).not.toHaveBeenCalled();
        await wrapper.findAll('fieldset input')[1].setValue('Hotel');
        await wrapper.get('fieldset button').trigger('click');
        expect(wrapper.get('fieldset input').element).toHaveProperty('value', 'Hotel');
        await submit.trigger('click');
        expect(service.submitForm).toHaveBeenCalledWith(entry, expect.any(String), {
            bindingId: 'binding',
            values: {
                expenses: [{ purpose: 'Hotel' }],
            },
            draftRevision: 0,
        });
    });

    it('omits a cleared optional answer from the submission', async () => {
        const { wrapper, service } = await openForm({ properties: { seal: { type: 'boolean', title: 'Seal' } } });
        const answer = wrapper.get('select[aria-label="Seal"]');
        await answer.setValue('false');
        await answer.setValue('');
        await wrapper.get('[data-testid="submit-application"]').trigger('click');
        expect(service.submitForm).toHaveBeenCalledWith(entry, expect.any(String), {
            bindingId: 'binding',
            values: {},
            draftRevision: 0,
        });
    });

    it('requires visible answers and clears them when an upstream answer changes', async () => {
        const { wrapper, service } = await openForm({
            properties: {
                notes: { type: 'string', title: 'Seal notes' },
                original: { type: 'boolean', title: 'Original' },
                seal: { type: 'boolean', title: 'Seal' },
            },
            'x-shopwell-visibility': [
                { field: 'original', source: 'seal', equals: true, required: false },
                { field: 'notes', source: 'original', equals: false, required: true },
            ],
        });
        const seal = wrapper.get('select[aria-label="Seal"]');
        expect(wrapper.find('input').exists()).toBe(false);
        await seal.setValue('true');
        await wrapper.get('select[aria-label="Original"]').setValue('false');
        await wrapper.get('[data-testid="submit-application"]').trigger('click');
        expect(wrapper.get('[role="alert"]').text()).toContain('Seal notes');
        expect(service.submitForm).not.toHaveBeenCalled();
        await wrapper.get('input').setValue('Internal copy');
        await seal.setValue('false');
        expect(wrapper.find('input').exists()).toBe(false);
        await seal.setValue('true');
        expect(wrapper.find('input').exists()).toBe(false);
        await wrapper.get('select[aria-label="Original"]').setValue('false');
        expect(wrapper.get('input').element.value).toBe('');
        await seal.setValue('false');
        await wrapper.get('[data-testid="submit-application"]').trigger('click');
        expect(service.submitForm).toHaveBeenCalledWith(entry, expect.any(String), {
            bindingId: 'binding',
            values: { seal: false },
            draftRevision: 0,
        });
    });

    it('requires an explanation for Other and discards it when the selected purpose changes', async () => {
        const { wrapper, service } = await openForm({
            properties: {
                purpose: {
                    type: 'string',
                    title: 'Purpose',
                    'x-shopwell-control': 'singleChoice',
                    'x-shopwell-settings': {
                        options: [
                            { value: 'purchase', label: 'Purchase' },
                            { value: 'other', label: 'Other' },
                        ],
                    },
                },
                notes: { type: 'string', title: 'Explanation' },
            },
            'x-shopwell-visibility': [{ field: 'notes', source: 'purpose', equals: 'other', required: true }],
        });
        const purpose = wrapper.get('select[aria-label="Purpose"]');
        expect(wrapper.find('input').exists()).toBe(false);
        await purpose.setValue('other');
        await wrapper.get('[data-testid="submit-application"]').trigger('click');
        expect(wrapper.get('[role="alert"]').text()).toContain('Explanation');
        expect(service.submitForm).not.toHaveBeenCalled();
        await wrapper.get('input').setValue('Travel');
        await purpose.setValue('purchase');
        expect(wrapper.find('input').exists()).toBe(false);
        await purpose.setValue('other');
        expect(wrapper.get('input').element.value).toBe('');
        await purpose.setValue('purchase');
        await wrapper.get('[data-testid="submit-application"]').trigger('click');
        expect(service.submitForm).toHaveBeenCalledWith(entry, expect.any(String), {
            bindingId: 'binding',
            values: { purpose: 'purchase' },
            draftRevision: 0,
        });
    });

    it('keeps row membership when visibility hides an entire preceding section', async () => {
        const { wrapper } = await openForm({
            properties: { notes: { type: 'string' }, show: { type: 'boolean', title: 'Show' } },
            'x-shopwell-layout': [['notes'], ['show']],
            'x-shopwell-sections': [
                { id: 'notes', title: 'Notes', rowCount: 1 },
                { id: 'settings', title: 'Settings', rowCount: 1 },
            ],
            'x-shopwell-visibility': [{ field: 'notes', source: 'show', equals: true, required: false }],
        });
        const titles = () => wrapper.findAll('.sw-approval-flow-submit__section h3').map((heading) => heading.text());
        expect(titles()).toEqual(['Settings']);
        await wrapper.get('select').setValue('true');
        expect(titles()).toEqual(['Notes', 'Settings']);
    });

    it('fills the available row when a weighted sibling is hidden', async () => {
        const { wrapper } = await openForm({
            properties: {
                show: { type: 'boolean', title: 'Show' },
                amount: { type: 'number' },
                currency: { type: 'string' },
            },
            'x-shopwell-layout': [['show'], ['amount', 'currency']],
            'x-shopwell-column-widths': { amount: 0.5, currency: 1 },
            'x-shopwell-visibility': [{ field: 'currency', source: 'show', equals: true, required: false }],
        });
        const row = wrapper.findAll('.sw-approval-flow-submit__row')[1];
        const weights = () =>
            row
                .findAll<HTMLElement>('.sw-approval-flow-submit__column')
                .map(({ element }) => element.style.getPropertyValue('--form-column-width'));
        expect(weights()).toEqual(['1']);
        await wrapper.get('select[aria-label="Show"]').setValue('true');
        expect(weights()).toEqual(['1', '2']);
        wrapper.unmount();
    });

    it('requires an explicit reload when the flow binding changes', async () => {
        const { wrapper, service } = await openForm();
        service.submitForm.mockRejectedValueOnce({ isAxiosError: true, response: { status: 409 } });
        await wrapper.get('input').setValue('Leave');
        await wrapper.get('select[aria-label="Paid"]').setValue('true');
        await wrapper.get('[data-testid="submit-application"]').trigger('click');
        await flushPromises();
        expect(wrapper.get('[data-testid="submit-application"]').attributes('disabled')).toBeDefined();
        expect(service.activeForm).toHaveBeenCalledTimes(1);
        await wrapper.get('[role="alert"] button').trigger('click');
        await flushPromises();
        expect(service.activeForm).toHaveBeenCalledTimes(2);
        expect(service.submitForm).toHaveBeenCalledTimes(1);
    });

    it('blocks submission if a published field needs an unavailable plugin input', async () => {
        const { wrapper } = await openForm({ properties: { team: { type: 'object', 'x-shopwell-control': 'org:team' } } });
        expect(wrapper.find('aside').exists()).toBe(true);
        expect(wrapper.get('[data-testid="submit-application"]').attributes('disabled')).toBeDefined();
    });

    it('waits for a selection when several request types are available', async () => {
        const other = { ...entry, type: 'approval:transfer', label: 'Transfer' };
        const { wrapper, service } = await openForm(schema, [entry, other]);
        expect(service.activeForm).not.toHaveBeenCalled();
        await wrapper.get('select').setValue(other.type);
        await flushPromises();
        expect(service.activeForm).toHaveBeenCalledWith(other);
        expect(wrapper.get('input').attributes('aria-label')).toBe('Reason');
    });

    it('keeps or discards edits when switching types, including clearing the selection', async () => {
        const other = { ...entry, type: 'form:expense', label: 'Expenses' };
        const { wrapper, service } = await openForm(schema, [entry, other]);
        const choose = async (type: string) => {
            await wrapper.get('select').setValue(type);
            await flushPromises();
        };
        await choose(entry.type);
        await wrapper.get('input').setValue('Edited');
        await choose(other.type);
        expect(service.activeForm).toHaveBeenCalledTimes(1);
        await wrapper.get('footer button:nth-child(2)').trigger('click');
        expect(wrapper.get('select').element.value).toBe(entry.type);
        expect(wrapper.get('input').element.value).toBe('Edited');
        await choose('');
        await wrapper.get('footer button:first-child').trigger('click');
        expect(wrapper.find('input').exists()).toBe(false);
        await choose(other.type);
        await wrapper.get('input').setValue('Temporary');
        await wrapper.get('input').setValue('');
        await choose(entry.type);
        expect(service.activeForm.mock.calls).toEqual([[entry], [other], [entry]]);
        expect(service.saveDraft).not.toHaveBeenCalled();
        expect(wrapper.emitted('close')).toBeUndefined();
    });

    it('opens the selected form only after saving the previous answers, with a fresh submission ID', async () => {
        const other = { ...entry, type: 'form:expense', label: 'Expenses' };
        const { wrapper, service, push } = await openForm(schema, [entry, other]);
        await wrapper.get('select').setValue(entry.type);
        await flushPromises();
        await wrapper.get('input').setValue('Partial leave request');
        service.saveDraft.mockRejectedValueOnce({ isAxiosError: true, response: { status: 422 } });
        const saveAndSwitch = async () => {
            await wrapper.get('select').setValue(other.type);
            await wrapper.get('footer button:last-child').trigger('click');
            await flushPromises();
        };
        await saveAndSwitch();
        expect(wrapper.get('[role="alert"]').text()).toContain('draftSaveError');
        expect(wrapper.get('select').element.value).toBe(entry.type);
        expect(wrapper.get('input').element.value).toBe('Partial leave request');
        expect(service.activeForm).toHaveBeenCalledTimes(1);
        await saveAndSwitch();
        expect(service.saveDraft.mock.calls[1]).toEqual(service.saveDraft.mock.calls[0]);
        expect(service.saveDraft).toHaveBeenLastCalledWith(entry, expect.any(String), {
            bindingId: 'binding',
            values: { reason: 'Partial leave request' },
            draftRevision: 0,
        });
        expect(wrapper.emitted('saved')).toHaveLength(1);
        expect(wrapper.emitted('close')).toBeUndefined();
        expect(push).not.toHaveBeenCalled();
        expect(wrapper.get('select').element.value).toBe(other.type);
        expect(wrapper.get('input').element.value).toBe('');
        await wrapper.get('[data-testid="save-draft"]').trigger('click');
        expect(service.saveDraft.mock.calls[2][1]).not.toBe(service.saveDraft.mock.calls[1][1]);
    });

    it('shows an empty state when no flow is active', async () => {
        const { wrapper, service } = await openForm(schema, []);
        expect(wrapper.find('mt-empty-state-stub').exists()).toBe(true);
        expect(service.activeForm).not.toHaveBeenCalled();
    });
});
