/** @sw-package framework */
import { transfer, createWrapper, cleanupWrapper } from './create-wrapper';

describe('transfer reapplication', () => {
    afterEach(() => {
        cleanupWrapper();
    });

    it.each([
        { state: 'canceled', approval: 'canceled', attempts: 0 },
        { state: 'failed', approval: 'approved', attempts: 1 },
    ] as const)(
        'opens the shared form for a $state transfer and navigates to the new request',
        async ({ state, approval, attempts }) => {
            const { wrapper, routerPush } = await createWrapper(
                { ...transfer, statusMachineState: { technicalName: state }, submitAttempts: attempts },
                () => true,
                {},
                { status: approval, canReapply: true },
            );

            expect(wrapper.find('.sw-finance-transfer-detail__button-submit').exists()).toBe(false);
            await wrapper.get('.sw-finance-transfer-detail__button-reapply').trigger('click');

            const modal = wrapper.getComponent({ name: 'sw-finance-transfer-create-modal' });
            expect(modal.attributes('source-transfer-id')).toBe('transfer-1');
            await wrapper.get('.reapply-created').trigger('click');
            await flushPromises();
            expect(routerPush).toHaveBeenCalledWith({ name: 'sw.finance.transferDetail', params: { id: 'new-transfer' } });
        },
    );

    it('links each reapplication to its transfer and shows its approval status', async () => {
        const { wrapper } = await createWrapper(
            transfer,
            () => false,
            {},
            {
                status: 'rejected',
                reapplications: [
                    { id: 'later', transferNo: 'PT1020', status: 'pending' },
                    { id: 'earlier', transferNo: 'PT1018', status: 'approved' },
                ],
            },
        );

        const rows = wrapper.findAll('.sw-finance-transfer-detail__reapplications li');
        expect(rows).toHaveLength(2);
        expect(rows[0].get('a').attributes('data-id')).toBe('later');
        expect(rows[0].text()).toContain('PT1020');
        expect(rows[0].text()).toContain('sw-finance.transfer.approval.status.pending');
        expect(rows[1].get('a').attributes('data-id')).toBe('earlier');
        expect(rows[1].text()).toContain('sw-finance.transfer.approval.status.approved');
    });

    it('does not offer reapplication without server eligibility or creator privilege', async () => {
        const { wrapper } = await createWrapper(transfer, () => false, {}, { status: 'rejected', canReapply: true });
        expect(wrapper.find('.sw-finance-transfer-detail__button-reapply').exists()).toBe(false);
    });
});
