/** @sw-package framework */
import type { PropType } from 'vue';
import { rowColumns, type FormField } from '../../form-layout';
import template from './sw-form-design-row-settings.html.twig';
import './sw-form-design-row-settings.scss';

type Preset = { name: string; sizes: number[]; widths: number[] };

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-form-design-row-settings',
    template,
    props: {
        selected: { type: String, required: true },
        row: { type: Array as PropType<FormField[]>, required: true },
        choosingPosition: { type: Boolean, default: false },
        movable: { type: Boolean, required: true },
    },
    emits: ['layout', 'move'],
    computed: {
        selectedColumn(): number {
            return this.columns.findIndex((column) => column.fields.some((field) => field.key === this.selected));
        },
        percent(): number {
            const total = this.columns.reduce((sum, column) => sum + column.width, 0);
            return Math.round((100 * this.columns[this.selectedColumn].width) / total);
        },
        columns() {
            return rowColumns(this.row);
        },
        presets(): Preset[] {
            const count = this.row.length;
            if (count < 2) {
                return [];
            }
            const singles = this.row.map(() => 1);
            const presets = [
                { name: 'across', sizes: singles, widths: singles },
                { name: 'down', sizes: [count], widths: [1] },
            ];
            if (count > 2) {
                presets.push(
                    { name: 'stackRight', sizes: [1, count - 1], widths: [1, 1] },
                    { name: 'stackLeft', sizes: [count - 1, 1], widths: [1, 1] },
                );
            }
            if (count > 3) {
                presets.push({ name: 'balanced', sizes: [Math.ceil(count / 2), Math.floor(count / 2)], widths: [1, 1] });
            }
            return presets;
        },
        ratios(): number[][] {
            if (this.columns.length === 2) {
                return [
                    [1, 2],
                    [1, 1],
                    [2, 1],
                ];
            }
            return this.columns.length > 2 ? [this.columns.map(() => 1)] : [];
        },
    },
    methods: {
        matches(sizes: number[]) {
            return sizes.length === this.columns.length && sizes.every((size, i) => size === this.columns[i].fields.length);
        },
        matchesRatio(widths: number[]) {
            return widths.every(
                (width, i) => Math.abs(width / widths[0] - this.columns[i].width / this.columns[0].width) < 0.001,
            );
        },
        applyPreset(preset: Preset) {
            if (!this.matches(preset.sizes)) {
                this.$emit('layout', preset.sizes, preset.widths);
            }
        },
        setPercent(percent: number | null) {
            if (percent === null || percent < 1 || percent > 99 || percent === this.percent) {
                return;
            }
            const widths = this.columns.map((column) => column.width);
            const others = widths.reduce((sum, width, index) => (index === this.selectedColumn ? sum : sum + width), 0);
            this.applyWidths(
                widths.map((width, index) => (index === this.selectedColumn ? percent : (width / others) * (100 - percent))),
            );
        },
        applyWidths(widths: number[]) {
            this.$emit(
                'layout',
                this.columns.map((column) => column.fields.length),
                widths,
            );
        },
    },
});
