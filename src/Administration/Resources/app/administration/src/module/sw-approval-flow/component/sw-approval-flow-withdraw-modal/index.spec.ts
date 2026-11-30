/** @sw-package framework */
import { flushPromises, shallowMount } from '@vue/test-utils';

async function createDialog(withdraw: jest.Mock) {
    return shallowMount(await wrapTestComponent('sw-approval-flow-withdraw-modal', { sync: true }), {
        props: { action: { path: 'example/withdraw', confirmationSnippet: 'example.confirm' } },
        global: {
            provide: { approvalFlowApiService: { withdraw } },
            stubs: {
                'mt-modal-root': { template: '<div><slot /></div>' },
                'mt-modal': { template: '<div><slot /><footer><slot name="footer" /></footer></div>' },
                'mt-button': { template: '<button><slot /></button>' },
                'mt-textarea': {
                    props: ['modelValue'],
                    template: '<textarea :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
                },
                'mt-banner': { template: '<div><slot /></div>' },
            },
        },
    });
}

describe('request withdrawal', () => {
    it('requires a reason, preserves it on network failure and refreshes after a successful retry', async () => {
        const withdraw = jest.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce(undefined);
        const dialog = await createDialog(withdraw);
        const confirm = () => dialog.get('footer button:last-child');
        expect(confirm().attributes('disabled')).toBeDefined();
        await dialog.get('textarea').setValue('  Wrong account  ');
        await confirm().trigger('click');
        await flushPromises();
        expect(dialog.get('[role="alert"]').text()).toContain('sw-approval-flow.withdraw.retry');
        expect(dialog.get('textarea').element.value).toBe('  Wrong account  ');
        await confirm().trigger('click');
        await flushPromises();
        expect(withdraw).toHaveBeenLastCalledWith('example/withdraw', 'Wrong account');
        expect(dialog.emitted('refresh')).toHaveLength(1);
    });

    it('offers a refresh when the approval has already ended', async () => {
        const withdraw = jest.fn().mockRejectedValue({ response: { status: 409 } });
        const dialog = await createDialog(withdraw);
        await dialog.get('textarea').setValue('Incorrect amount');
        await dialog.get('footer button:last-child').trigger('click');
        await flushPromises();
        await dialog.get('footer button:last-child').trigger('click');
        expect(withdraw).toHaveBeenCalledTimes(1);
        expect(dialog.emitted('refresh')).toHaveLength(1);
    });
});
