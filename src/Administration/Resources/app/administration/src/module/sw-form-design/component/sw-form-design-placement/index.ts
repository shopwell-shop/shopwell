/** @sw-package framework */
import type { PropType } from 'vue';
import { rowColumns, type FormField, type FieldPlacement } from '../../form-layout';
import template from './sw-form-design-placement.html.twig';
import './sw-form-design-placement.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-form-design-placement',
    template,
    props: {
        sections: { type: Array as PropType<{ id: string; title: string; rows: FormField[][] }[]>, required: true },
        field: { type: Object as PropType<FormField>, required: true },
    },
    emits: ['place', 'cancel'],
    computed: {
        destinations() {
            const availableColumns = (row: FormField[]) =>
                rowColumns(row)
                    .map(({ fields, width }) => ({ fields: fields.filter((item) => item.key !== this.field.key), width }))
                    .filter((column) => column.fields.length);
            return this.sections.map(({ id, title, rows }) => ({
                id,
                title,
                rows: rows.map(availableColumns).filter((row) => row.length),
            }));
        },
    },
    mounted() {
        (this.$refs.picker as HTMLElement).focus();
    },
    methods: {
        target(anchor: FormField, edge: FieldPlacement['edge'], sectionId: string) {
            return {
                type: 'button' as const,
                class: 'sw-form-design-placement__target',
                title: this.$t('sw-form-design.position.' + edge, { field: anchor.label }),
                'aria-label': this.$t('sw-form-design.position.' + edge, { field: anchor.label }),
                onClick: () => this.$emit('place', { anchor: anchor.key, edge }, sectionId),
            };
        },
    },
});
