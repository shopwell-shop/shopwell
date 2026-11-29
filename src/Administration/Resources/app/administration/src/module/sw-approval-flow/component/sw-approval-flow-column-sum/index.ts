/** @sw-package framework */
import type { PropType } from 'vue';
import { numericColumns, sumComparisons } from '../../designer/approval-column-sum';
import type { ConditionField } from '../../designer/approval-condition.extension';
import template from './sw-approval-flow-column-sum.html.twig';
import './sw-approval-flow-column-sum.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-approval-flow-column-sum',
    template,
    props: {
        field: { type: Object as PropType<ConditionField>, required: true },
        modelValue: { type: Object as PropType<Record<string, unknown>>, default: () => ({}) },
        error: { type: Object as PropType<{ detail: string }>, default: undefined },
        disabled: { type: Boolean, default: false },
    },
    emits: ['update:modelValue'],
    computed: {
        columns() {
            return numericColumns(this.field);
        },
        hasColumn(): boolean {
            return this.columns.some(({ value }) => value === this.modelValue.column);
        },
        comparisons() {
            return sumComparisons;
        },
    },
    methods: {
        update(change: Record<string, unknown>) {
            this.$emit('update:modelValue', { comparison: '>=', ...this.modelValue, ...change });
        },
    },
});
