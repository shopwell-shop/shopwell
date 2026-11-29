/** @sw-package framework */
import type { PropType } from 'vue';
import { lineItemColumns, type LineItemColumn } from '../../line-items';
import template from './sw-form-design-line-items-settings.html.twig';
import './sw-form-design-line-items-settings.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-form-design-line-items-settings',
    template,
    inheritAttrs: false,
    props: {
        modelValue: { type: Object as PropType<Record<string, unknown>>, required: true },
        columnTypes: { type: Array as PropType<{ value: string; snippet: string; numeric: boolean }[]>, required: true },
        disabled: { type: Boolean, default: false },
    },
    emits: ['update:modelValue'],
    computed: {
        columns() {
            return lineItemColumns(this.modelValue);
        },
        numericKinds() {
            return new Set(this.columnTypes.filter(({ numeric }) => numeric).map(({ value }) => value));
        },
        options() {
            return this.columnTypes.map(({ value, snippet }) => ({ value, label: this.$t(snippet) }));
        },
    },
    methods: {
        addColumn(kind: string) {
            const option = this.options.find(({ value }) => value === kind);
            if (option) {
                this.update([
                    ...this.columns,
                    { key: 'col_' + Shopwell.Utils.createId(), label: option.label, kind, required: false },
                ]);
            }
        },
        changeColumn(key: string, patch: Partial<LineItemColumn>) {
            this.update(this.columns.map((column) => (column.key === key ? { ...column, ...patch } : column)));
        },
        update(columns: LineItemColumn[]) {
            this.$emit('update:modelValue', { ...this.modelValue, columns });
        },
    },
});
