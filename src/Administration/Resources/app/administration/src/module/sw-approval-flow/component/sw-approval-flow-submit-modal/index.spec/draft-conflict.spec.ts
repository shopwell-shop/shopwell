/** @sw-package framework */
import { flushPromises } from '@vue/test-utils';
import { entry, openForm, schema } from './open-form';

const latest = {
    entry,
    schema,
    bindingId: 'latest-binding',
    values: { reason: 'Saved in another window', paid: false },
    title: 'Updated title',
    revision: 4,
};

async function openConflictingDraft() {
    const { wrapper, service } = await openForm(schema, [entry], undefined, 'my-draft');
    service.saveDraft.mockRejectedValueOnce({ isAxiosError: true, response: { status: 409 } });
    await wrapper.get('input').setValue('Local changes');
    await wrapper.get('[data-testid="save-draft"]').trigger('click');
    await flushPromises();
    return { wrapper, service };
}

describe('reopening a conflicting application draft', () => {
    it('retains local answers after a read failure and cancellation, then saves with the confirmed revision', async () => {
        const { wrapper, service } = await openConflictingDraft();
        service.resumeDraft.mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(latest);

        const reopen = async () => {
            await wrapper.get('[role="alert"] button').trigger('click');
            await flushPromises();
        };
        await reopen();
        expect(wrapper.get('[role="alert"]').text()).toContain('draftReloadError');
        expect(wrapper.get('input').element.value).toBe('Local changes');
        expect(wrapper.get('[data-testid="save-draft"]').attributes('disabled')).toBeDefined();

        await reopen();
        await wrapper.get('footer button:first-child').trigger('click');
        expect(wrapper.get('input').element.value).toBe('Local changes');
        expect(wrapper.get('[role="dialog"]').attributes('title')).toBe('September leave');
        expect(wrapper.get('[role="alert"]').text()).toContain('draftConflict');
        expect(service.saveDraft).toHaveBeenCalledTimes(1);

        await reopen();
        await wrapper.get('footer button:last-child').trigger('click');
        expect(wrapper.get('[role="dialog"]').attributes('title')).toBe(latest.title);
        expect(wrapper.get('input').element.value).toBe(latest.values.reason);
        await wrapper.get('input').setValue('Reviewed');
        await wrapper.get('[data-testid="save-draft"]').trigger('click');
        expect(service.saveDraft).toHaveBeenLastCalledWith(entry, 'my-draft', {
            bindingId: latest.bindingId,
            values: { reason: 'Reviewed', paid: false },
            draftRevision: latest.revision,
        });
        wrapper.unmount();
    });

    it('keeps the close confirmation active when an outstanding read completes', async () => {
        const { wrapper, service } = await openConflictingDraft();
        let finishReload!: (value: typeof latest) => void;
        service.resumeDraft.mockReturnValueOnce(
            new Promise<typeof latest>((resolve) => {
                finishReload = resolve;
            }),
        );
        await wrapper.get('[role="alert"] button').trigger('click');
        expect(wrapper.get('input').element.value).toBe('Local changes');
        expect(wrapper.get('[role="alert"] button').attributes('disabled')).toBeDefined();

        await wrapper.get('footer button:first-child').trigger('click');
        finishReload(latest);
        await flushPromises();
        expect(wrapper.get('[role="dialog"]').attributes('title')).toBe('sw-approval-flow.submit.unsavedTitle');
        await wrapper.get('footer button:nth-child(2)').trigger('click');
        expect(wrapper.get('input').element.value).toBe('Local changes');
        expect(wrapper.get('[role="dialog"]').attributes('title')).toBe('September leave');
        wrapper.unmount();
    });
});
