/** @sw-package framework */
import type { PropType } from 'vue';
import template from './sw-form-design-line-items-reader.html.twig';
import './sw-form-design-line-items-reader.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-form-design-line-items-reader',
    template,
    inject: ['formControlRegistry'],
    props: {
        columns: {
            type: Array as PropType<{ key: string; label: string; control?: string | null; total?: string | null }[]>,
            required: true,
        },
        value: { type: Array as PropType<Record<string, unknown>[]>, required: true },
    },
    data() {
        return { page: 1, limit: 5 };
    },
    methods: {
        changeLimit(limit: number) {
            this.limit = limit;
            this.page = 1;
        },
    },
    computed: {
        totals() {
            return this.columns.flatMap(({ key, label, total }) => (total === undefined ? [] : [{ key, label, total }]));
        },
        headers() {
            return this.columns.map(({ key, label }, position) => ({
                property: 'cell_' + key,
                label,
                position,
                renderer: 'text' as const,
                sortable: false,
                allowResize: false,
            }));
        },
        cellReaders() {
            return this.columns.flatMap(({ key, control }) => {
                const component = control && this.formControlRegistry.getReader(control);
                return component ? [{ key, component, slot: 'column-cell_' + key }] : [];
            });
        },
        rows() {
            const offset = (this.page - 1) * this.limit;
            return this.value.slice(offset, offset + this.limit).map((row, index) => {
                const cells = Object.fromEntries(
                    this.columns.map(({ key }) => {
                        const value = row[key];
                        const text =
                            typeof value === 'boolean' ? this.$t(value ? 'global.default.yes' : 'global.default.no') : value;
                        return ['cell_' + key, text ?? '—'];
                    }),
                );
                return { id: String(index + offset), values: row, ...cells };
            });
        },
    },
});
