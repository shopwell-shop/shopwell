/** @sw-package framework */
import Decimal from 'decimal.js';
import { toRaw, type PropType } from 'vue';
import type { LineItemInputColumn } from '../../line-items';
import template from './sw-form-design-line-items-input.html.twig';
import './sw-form-design-line-items-input.scss';

// Accommodate the exponent range of finite JS numbers plus carry from adding up to 2^32 rows.
const CellDecimal = Decimal.clone({ precision: 650 });

type Row = Record<string, unknown>;

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-form-design-line-items-input',
    template,
    props: {
        columns: { type: Array as PropType<LineItemInputColumn[]>, required: true },
        modelValue: { type: Array as PropType<Row[]>, default: () => [] },
        label: { type: String, required: true },
        required: { type: Boolean, default: false },
        disabled: { type: Boolean, default: false },
        placeholder: { type: String, default: '' },
    },
    emits: ['update:modelValue'],
    setup() {
        const ids = new WeakMap<Row, string>();
        function rowId(row: Row) {
            const id = ids.get(toRaw(row)) ?? Shopwell.Utils.createId();
            ids.set(toRaw(row), id);
            return id;
        }
        return { ids, rowId };
    },
    computed: {
        totals() {
            return this.columns
                .filter((column) => column.showTotal)
                .map(({ key, label }) => {
                    let sum: Decimal | undefined;
                    for (const row of this.modelValue) {
                        const amount = row[key];
                        if (typeof amount === 'number' && Number.isFinite(amount)) {
                            sum = sum ? sum.plus(amount) : new CellDecimal(amount);
                        }
                    }
                    return { key, label, total: sum?.toFixed() ?? null };
                });
        },
    },
    methods: {
        updateCell(index: number, column: LineItemInputColumn, value: unknown) {
            const previous = this.modelValue[index];
            const row = { ...previous };
            const answer = column.input.normalize ? column.input.normalize(value) : value;
            if (answer === undefined || answer === null || answer === '') {
                delete row[column.key];
            } else {
                row[column.key] = answer;
            }
            this.ids.set(row, this.rowId(previous));
            this.$emit(
                'update:modelValue',
                this.modelValue.map((item, i) => (i === index ? row : item)),
            );
        },
    },
});
