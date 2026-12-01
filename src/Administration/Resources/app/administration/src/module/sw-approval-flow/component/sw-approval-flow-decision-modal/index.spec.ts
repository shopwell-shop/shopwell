/** @sw-package framework */
import { flushPromises, shallowMount } from '@vue/test-utils';

async function createWrapper(
    decide = jest.fn().mockResolvedValue({ aggregateVersion: 4 }),
    action = 'approved',
    actions: Record<string, jest.Mock> = {},
    props: {
        allowPostApproval?: boolean;
        steps?: { id: string; nodeId: string; diagramId: string; label: string }[];
    } = {},
) {
    const wrapper = shallowMount(await wrapTestComponent('sw-approval-flow-decision-modal', { sync: true }), {
        props: { instanceId: 'instance', taskId: 'task', nodeLabel: 'Payment review', expectedVersion: 3, action, ...props },
        global: {
            provide: { approvalFlowApiService: { decide, ...actions } },
            mocks: { $t: (key: string, params?: { number: number }) => (params ? `Step ${params.number}` : key) },
            stubs: {
                'sw-modal': {
                    props: ['subtitle'],
                    template: '<section><header>{{ subtitle }}</header><slot/><slot name="modal-footer"/></section>',
                },
                'mt-button': { props: ['disabled'], template: '<button :disabled="disabled"><slot/></button>' },
                'mt-banner': { template: '<div role="alert"><slot/></div>' },
                'mt-select': {
                    props: [
                        'modelValue',
                        'options',
                        'disabled',
                        'searchFunction',
                        'hint',
                    ],
                    template: `<div>
                        <input v-if="searchFunction" type="search" @input="searchFunction({ searchTerm: $event.target.value })">
                        <p v-if="hint">{{ hint }}</p>
                        <select :value="modelValue" :disabled="disabled" @change="$emit('update:modelValue', $event.target.value || null)"><option value=""/><option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option></select>
                    </div>`,
                },
                'mt-switch': {
                    props: ['modelValue', 'disabled'],
                    template: `<input type="checkbox" :checked="modelValue" :disabled="disabled" @change="$emit('update:modelValue', $event.target.checked)">`,
                },
                'mt-textarea': {
                    props: ['modelValue', 'disabled'],
                    template: `<textarea :value="modelValue" :disabled="disabled" @input="$emit('update:modelValue', $event.target.value)"/>`,
                },
            },
        },
    });
    return { wrapper, decide };
}

describe('personal approval decision confirmation', () => {
    it.each(['approved', 'rejected'])('submits the confirmed %s opinion with its original version', async (outcome) => {
        const { wrapper, decide } = await createWrapper(undefined, outcome);
        await wrapper.find('textarea').setValue('Reviewed the transfer.');
        await wrapper.find('[data-testid="decision-submit"]').trigger('click');
        await flushPromises();

        expect(decide).toHaveBeenCalledWith('instance', 'task', {
            commandId: expect.stringMatching(/^[a-f0-9]{32}$/) as string,
            expectedVersion: 3,
            outcome,
            reason: 'Reviewed the transfer.',
        });
        expect(wrapper.emitted('completed')).toHaveLength(1);
    });

    /** @characterization */
    it('names only eligible executions and qualifies duplicate names and repeat visits within their diagram', async () => {
        const steps = [
            { id: 'finance', diagramId: 'root', nodeId: 'review', label: 'Finance' },
            { id: 'other-flow', diagramId: 'subflow', nodeId: 'review', label: 'Finance' },
            { id: 'risk-first', diagramId: 'root', nodeId: 'risk', label: 'Risk' },
            { id: 'risk-again', diagramId: 'root', nodeId: 'risk', label: 'Risk' },
            { id: 'buyer', diagramId: 'root', nodeId: 'buyer', label: 'Manager' },
            { id: 'seller', diagramId: 'root', nodeId: 'seller', label: 'Manager' },
            { id: 'unnamed', diagramId: 'root', nodeId: 'unnamed', label: 'Step 2' },
        ];
        const returnTargets = jest.fn().mockResolvedValue([
            { executionId: 'risk-again', nodeId: 'risk', sequence: 8 },
            { executionId: 'seller', nodeId: 'seller', sequence: 6 },
            { executionId: 'buyer', nodeId: 'buyer', sequence: 5 },
            { executionId: 'finance', nodeId: 'review', sequence: 4 },
            { executionId: 'unnamed', nodeId: 'unnamed', sequence: 2 },
        ]);
        const returnTask = jest.fn().mockResolvedValue({});
        const { wrapper } = await createWrapper(undefined, 'return', { returnTargets, returnTask }, { steps });
        await flushPromises();

        expect(
            wrapper
                .findAll('option')
                .slice(1)
                .map((option) => option.text()),
        ).toEqual([
            'Risk · Step 8',
            'Manager · Step 6',
            'Manager · Step 5',
            'Finance',
            'Step 2',
        ]);

        await wrapper.get('select').setValue('seller');
        expect(wrapper.get('header').text()).toBe('Payment review');
        await wrapper.get('textarea').setValue('Please review again.');
        await wrapper.get('[data-testid="decision-submit"]').trigger('click');
        expect(returnTask).toHaveBeenCalledWith(
            'instance',
            'task',
            expect.objectContaining({ targetExecutionId: 'seller' }),
        );
    });

    it('requires a target and reason and retries the same return command', async () => {
        const returnTask = jest.fn().mockRejectedValueOnce(new Error('response lost')).mockResolvedValueOnce({});
        const returnTargets = jest.fn().mockResolvedValue([{ executionId: 'earlier', nodeId: 'finance', sequence: 2 }]);
        const { wrapper, decide } = await createWrapper(undefined, 'return', { returnTask, returnTargets });
        await flushPromises();
        expect(returnTargets).toHaveBeenCalledWith('instance', 'task');

        const submit = wrapper.find('[data-testid="decision-submit"]');
        expect(submit.attributes('disabled')).toBeDefined();
        await wrapper.find('select').setValue('earlier');
        expect(submit.attributes('disabled')).toBeDefined();
        await wrapper.find('textarea').setValue('  Recheck the transfer.  ');
        await wrapper.find('select').setValue('');
        expect(submit.attributes('disabled')).toBeDefined();
        await wrapper.find('select').setValue('earlier');
        await submit.trigger('click');
        await flushPromises();

        expect(wrapper.find('select').attributes('disabled')).toBeDefined();
        expect(wrapper.find('textarea').attributes('disabled')).toBeDefined();
        await submit.trigger('click');
        await flushPromises();
        expect(decide).not.toHaveBeenCalled();
        expect(returnTask).toHaveBeenCalledTimes(2);
        expect(returnTask).toHaveBeenCalledWith('instance', 'task', {
            commandId: expect.stringMatching(/^[a-f0-9]{32}$/) as string,
            expectedVersion: 3,
            targetExecutionId: 'earlier',
            reason: 'Recheck the transfer.',
        });
        expect(returnTask.mock.calls[1]).toEqual(returnTask.mock.calls[0]);
        expect(wrapper.emitted('completed')).toHaveLength(1);
    });

    it.each(['transfer', 'addSign'])('submits %s to the selected reviewer with the original version', async (action) => {
        const assign = jest.fn().mockResolvedValue({});
        const transferCandidates = jest.fn().mockResolvedValue([
            { id: 'peer', name: 'Lin', username: 'lin.sales' },
            { id: 'reviewer', name: 'Lin', username: 'lin.finance' },
        ]);
        const { wrapper, decide } = await createWrapper(undefined, action, {
            [action === 'transfer' ? 'transferTask' : 'addSign']: assign,
            transferCandidates,
        });
        await flushPromises();

        expect(transferCandidates).toHaveBeenCalledWith('instance', 'task', '');
        expect(wrapper.get('option[value="peer"]').text()).toBe('Lin · lin.sales');
        expect(wrapper.get('option[value="reviewer"]').text()).toBe('Lin · lin.finance');
        await wrapper.find('select').setValue('reviewer');
        const submit = wrapper.find('[data-testid="decision-submit"]');
        expect(submit.attributes('disabled')).toBeDefined();
        await wrapper.find('textarea').setValue('  Please review.  ');
        await submit.trigger('click');
        await flushPromises();

        expect(decide).not.toHaveBeenCalled();
        expect(assign).toHaveBeenCalledWith('instance', 'task', {
            commandId: expect.stringMatching(/^[a-f0-9]{32}$/) as string,
            expectedVersion: 3,
            assigneeId: 'reviewer',
            reason: 'Please review.',
        });
        expect(wrapper.emitted('completed')).toHaveLength(1);
    });

    /** @characterization */
    it('keeps the reason and allows transfer after a failed reviewer search recovers', async () => {
        const candidates = [{ id: 'lin', name: 'Lin', username: 'lin.finance' }];
        const transferCandidates = jest
            .fn()
            .mockResolvedValueOnce(candidates)
            .mockRejectedValueOnce(new Error())
            .mockResolvedValue(candidates);
        const transferTask = jest.fn().mockResolvedValue({});
        const { wrapper } = await createWrapper(undefined, 'transfer', { transferCandidates, transferTask });
        await flushPromises();

        await wrapper.get('textarea').setValue('Please check the invoice.');
        await wrapper.get('input[type="search"]').setValue('finance');
        await flushPromises();
        expect(wrapper.text()).toContain('sw-approval-flow.decision.reviewerSearchFailed');
        expect(wrapper.find('[data-testid="decision-refresh"]').exists()).toBe(false);

        await wrapper.get('input[type="search"]').setValue('lin');
        await flushPromises();
        expect(wrapper.text()).not.toContain('sw-approval-flow.decision.reviewerSearchFailed');
        await wrapper.get('select').setValue('lin');
        await wrapper.get('[data-testid="decision-submit"]').trigger('click');
        expect(transferTask).toHaveBeenCalledWith(
            'instance',
            'task',
            expect.objectContaining({
                assigneeId: 'lin',
                reason: 'Please check the invoice.',
            }),
        );
    });

    it('can add a reviewer while submitting an approval', async () => {
        const approveAndAddSign = jest.fn().mockResolvedValue({});
        const transferCandidates = jest.fn().mockResolvedValue([
            { id: 'peer', name: 'Lin', username: 'lin.sales' },
            { id: 'reviewer', name: 'Lin', username: 'lin.finance' },
        ]);
        const { wrapper, decide } = await createWrapper(
            undefined,
            'approved',
            { approveAndAddSign, transferCandidates },
            { allowPostApproval: true },
        );

        await wrapper.find('[data-testid="decision-post-sign"]').setValue(true);
        await flushPromises();
        expect(transferCandidates).toHaveBeenCalledWith('instance', 'task', '');
        expect(wrapper.get('option[value="peer"]').text()).toBe('Lin · lin.sales');
        expect(wrapper.get('option[value="reviewer"]').text()).toBe('Lin · lin.finance');
        const submit = wrapper.find('[data-testid="decision-submit"]');
        expect(submit.attributes('disabled')).toBeDefined();
        await wrapper.find('select').setValue('reviewer');
        await wrapper.find('textarea').setValue('Please verify the recipient.');
        await submit.trigger('click');
        await flushPromises();

        expect(decide).not.toHaveBeenCalled();
        expect(approveAndAddSign).toHaveBeenCalledWith('instance', 'task', {
            commandId: expect.stringMatching(/^[a-f0-9]{32}$/) as string,
            expectedVersion: 3,
            assigneeId: 'reviewer',
            reason: 'Please verify the recipient.',
        });
        expect(wrapper.emitted('completed')).toHaveLength(1);
    });

    it('shows an empty state when no earlier node can be reopened', async () => {
        const returnTask = jest.fn();
        const { wrapper } = await createWrapper(undefined, 'return', {
            returnTask,
            returnTargets: jest.fn().mockResolvedValue([]),
        });
        await flushPromises();

        expect(wrapper.text()).toContain('sw-approval-flow.decision.noReturnTargets');
        expect(wrapper.find('[data-testid="decision-submit"]').exists()).toBe(false);
        expect(returnTask).not.toHaveBeenCalled();
    });

    it('retries an unknown result with the same command and keeps the opinion frozen', async () => {
        const decide = jest
            .fn()
            .mockRejectedValueOnce(new Error('connection lost'))
            .mockResolvedValueOnce({ aggregateVersion: 4 });
        const { wrapper } = await createWrapper(decide);
        await wrapper.find('textarea').setValue('Original opinion.');
        await wrapper.find('[data-testid="decision-submit"]').trigger('click');
        await flushPromises();

        expect(wrapper.find('[role="alert"]').text()).toContain('sw-approval-flow.decision.retryError');
        expect(wrapper.find('textarea').attributes('disabled')).toBeDefined();
        await wrapper.find('[data-testid="decision-submit"]').trigger('click');
        await flushPromises();
        expect(decide).toHaveBeenCalledTimes(2);
        expect(decide.mock.calls[1]).toEqual(decide.mock.calls[0]);
        expect(wrapper.emitted('completed')).toHaveLength(1);
    });

    it('offers a reload after a conflict and never silently resubmits at a newer version', async () => {
        const { wrapper, decide } = await createWrapper(jest.fn().mockRejectedValue({ response: { status: 409 } }));
        await wrapper.find('[data-testid="decision-submit"]').trigger('click');
        await flushPromises();

        expect(wrapper.find('[role="alert"]').text()).toContain('sw-approval-flow.decision.conflict');
        expect(wrapper.find('[data-testid="decision-submit"]').exists()).toBe(false);
        await wrapper.find('[data-testid="decision-refresh"]').trigger('click');
        expect(wrapper.emitted('refresh')).toHaveLength(1);
        expect(decide).toHaveBeenCalledTimes(1);
    });

    it.each([
        401,
        403,
        400,
        404,
    ])('stops resubmission after a definitive %s rejection', async (status) => {
        const { wrapper, decide } = await createWrapper(jest.fn().mockRejectedValue({ response: { status } }));
        await wrapper.find('[data-testid="decision-submit"]').trigger('click');
        await flushPromises();
        expect(wrapper.find('[data-testid="decision-submit"]').exists()).toBe(false);
        expect(wrapper.find('[data-testid="decision-refresh"]').exists()).toBe(true);
        expect(decide).toHaveBeenCalledTimes(1);
    });

    it('reloads after dismissing an uncertain command so a saved opinion is not shown as pending', async () => {
        const { wrapper } = await createWrapper(jest.fn().mockRejectedValue(new Error('response lost')));
        await wrapper.find('[data-testid="decision-submit"]').trigger('click');
        await flushPromises();
        await wrapper.find('button').trigger('click');

        expect(wrapper.emitted('refresh')).toHaveLength(1);
    });

    it('disables duplicate submission while the response is pending', async () => {
        let resolve!: (value: object) => void;
        const { wrapper, decide } = await createWrapper(
            jest.fn().mockReturnValue(
                new Promise((done) => {
                    resolve = done;
                }),
            ),
        );
        await wrapper.find('[data-testid="decision-submit"]').trigger('click');
        expect(wrapper.find('[data-testid="decision-submit"]').attributes('disabled')).toBeDefined();
        await wrapper.find('[data-testid="decision-submit"]').trigger('click');
        expect(decide).toHaveBeenCalledTimes(1);
        wrapper.unmount();
        resolve({ aggregateVersion: 4 });
        await flushPromises();
        expect(wrapper.emitted('completed')).toBeUndefined();
    });
});
