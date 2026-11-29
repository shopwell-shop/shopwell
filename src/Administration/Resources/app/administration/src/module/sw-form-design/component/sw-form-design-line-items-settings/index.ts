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
        factorColumns() {
            return this.columns.filter((column) => this.numericKinds.has(column.kind) && !column.productOf);
        },
        referencedKeys() {
            return new Set(this.columns.flatMap((column) => column.productOf ?? []));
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
        factorOptions(key: string) {
            return this.factorColumns
                .filter((column) => column.key !== key)
                .map((column) => ({ value: column.key, label: column.label }));
        },
        toggleProduct(column: LineItemColumn, enabled: boolean) {
            if (!enabled) {
                const manual = { ...column };
                delete manual.productOf;
                this.update(this.columns.map((current) => (current.key === column.key ? manual : current)));
                return;
            }
            const [left, right = left] = this.factorOptions(column.key);
            if (left) {
                this.changeColumn(column.key, { productOf: [left.value, right.value] });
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
