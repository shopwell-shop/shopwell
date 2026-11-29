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
        rows: { type: Array as PropType<FormField[][]>, required: true },
        field: { type: Object as PropType<FormField>, required: true },
    },
    emits: ['place', 'cancel'],
    computed: {
        destinations() {
            return this.rows
                .map((row) =>
                    rowColumns(row)
                        .map(({ fields, width }) => ({
                            fields: fields.filter((item) => item.key !== this.field.key),
                            width,
                        }))
                        .filter((column) => column.fields.length),
                )
                .filter((row) => row.length);
        },
    },
    mounted() {
        (this.$refs.picker as HTMLElement).focus();
    },
    methods: {
        target(anchor: FormField, edge: FieldPlacement['edge']) {
            return {
                type: 'button' as const,
                class: 'sw-form-design-placement__target',
                title: this.$t('sw-form-design.position.' + edge, { field: anchor.label }),
                'aria-label': this.$t('sw-form-design.position.' + edge, { field: anchor.label }),
                onClick: () => this.$emit('place', { anchor: anchor.key, edge }),
            };
        },
    },
});
