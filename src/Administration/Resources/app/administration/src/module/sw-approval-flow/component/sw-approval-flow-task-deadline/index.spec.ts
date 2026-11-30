/** @sw-package framework */
import { shallowMount } from '@vue/test-utils';
import { nextTick } from 'vue';

describe('approval task deadline', () => {
    it('uses the user’s calendar day and updates an open task when its deadline passes', async () => {
        const previousUser = Shopwell.Store.get('session').currentUser;
        jest.useFakeTimers({ now: new Date('2026-12-01T15:59:59Z') });
        Shopwell.Store.get('session').currentUser = { timeZone: 'Asia/Shanghai' } as Entity<'user'>;
        const wrapper = shallowMount(await wrapTestComponent('sw-approval-flow-task-deadline', { sync: true }), {
            props: { dueAt: '2026-12-01T16:00:01Z', active: true },
            global: {
                mocks: {
                    $t: (key: string, values?: { time?: string; date?: string }) =>
                        [key, values?.time ?? values?.date].join(' ').trim(),
                },
                stubs: { 'mt-badge': { template: '<span><slot/></span>' } },
            },
        });

        try {
            expect(wrapper.text()).toContain('sw-approval-flow.deadline.date');
            jest.advanceTimersByTime(1000);
            await nextTick();
            expect(wrapper.text()).toContain('sw-approval-flow.deadline.today');
            jest.advanceTimersByTime(1000);
            await nextTick();
            expect(wrapper.text()).toBe('sw-approval-flow.deadline.overdue');
            expect(wrapper.get('time').attributes('title')).toContain('sw-approval-flow.deadline.date');
        } finally {
            wrapper.unmount();
            Shopwell.Store.get('session').currentUser = previousUser;
            jest.useRealTimers();
        }
    });

    it('keeps the absolute deadline for a task that is already finished', async () => {
        const wrapper = shallowMount(await wrapTestComponent('sw-approval-flow-task-deadline', { sync: true }), {
            props: { dueAt: '2020-12-01T00:00:00Z', active: false },
        });
        expect(wrapper.text()).toContain('sw-approval-flow.deadline.date');
        wrapper.unmount();
    });
});
