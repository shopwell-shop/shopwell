/** @sw-package framework */
import { createSharedComposable, useNow } from '@vueuse/core';
import { computed } from 'vue';
import template from './sw-approval-flow-task-deadline.html.twig';

function calendarDay(value: string): string {
    return Shopwell.Utils.format.date(value, { hour: undefined, minute: undefined });
}

const useDeadlineClock = createSharedComposable(() => {
    const now = useNow({ interval: 1_000 });
    const today = computed(() => calendarDay(now.value.toISOString()));
    return { now, today };
});

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,
    props: {
        dueAt: { type: String, required: true },
        active: { type: Boolean, default: true },
    },
    setup: useDeadlineClock,
    computed: {
        overdue(): boolean {
            return this.active && this.now.getTime() >= Date.parse(this.dueAt);
        },
        dueDay(): string {
            return calendarDay(this.dueAt);
        },
        absoluteLabel(): string {
            const date = Shopwell.Utils.format.date(this.dueAt, { month: 'numeric' });
            return this.$t('sw-approval-flow.deadline.date', { date });
        },
        label(): string {
            if (this.active && this.dueDay === this.today) {
                const time = Shopwell.Utils.format.date(this.dueAt, {
                    year: undefined,
                    month: undefined,
                    day: undefined,
                    hour: '2-digit',
                    minute: '2-digit',
                });
                return this.$t('sw-approval-flow.deadline.today', { time });
            }
            return this.absoluteLabel;
        },
    },
});
