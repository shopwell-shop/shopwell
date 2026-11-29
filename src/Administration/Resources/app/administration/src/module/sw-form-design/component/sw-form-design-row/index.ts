/** @sw-package framework */
import { ref, type PropType } from 'vue';
import { useResizeObserver } from '@vueuse/core';
import { formColumnWeights } from 'src/app/service/form-control-registry';
import { rowColumns, type FieldPlacement, type FormField } from '../../form-layout';
import template from './sw-form-design-row.html.twig';
import './sw-form-design-row.scss';

type Resize = {
    pointerId: number;
    column: number;
    startX: number;
    startShare: number;
    pairWidth: number;
    share: number;
};

const widthSteps = 12;

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-form-design-row',
    template,
    props: {
        fields: { type: Array as PropType<FormField[]>, required: true },
        active: { type: Boolean, required: true },
        desktop: { type: Boolean, required: true },
        placement: { type: Object as PropType<FieldPlacement>, default: null },
        movingField: { type: Object as PropType<FormField>, default: null },
    },
    emits: ['resize', 'append-preview', 'drop-field'],
    setup() {
        const row = ref<HTMLElement>();
        const lineEnds = ref<number[]>([]);
        function measureLines() {
            const cells = Array.from(row.value?.querySelectorAll<HTMLElement>(':scope > .sw-form-design-row__column') ?? []);
            lineEnds.value = cells.flatMap((cell, index) => {
                const next = cells[index + 1];
                return next && next.offsetTop !== cell.offsetTop ? [index] : [];
            });
        }
        useResizeObserver(row, measureLines);

        return { row, lineEnds, measureLines };
    },
    watch: {
        fields: { handler: 'measureLines', flush: 'post' },
    },
    data() {
        return { resizing: null as Resize | null };
    },
    computed: {
        columns() {
            return rowColumns(this.fields);
        },
        widths(): number[] {
            return this.columns.map((column) => column.width);
        },
        displayedWidths(): number[] {
            const resize = this.resizing;
            return resize ? this.splitWidths(resize.column, resize.share) : this.widths;
        },
        flexWeights(): number[] {
            return formColumnWeights(this.displayedWidths);
        },
        insertion(): { width: number; inserted: boolean }[] {
            const target = this.placement;
            if (!target || (target.edge !== 'left' && target.edge !== 'right')) {
                return [];
            }
            const remaining = this.columns
                .map(({ fields, width }) => ({
                    fields: fields.filter((field) => field.key !== this.movingField?.key),
                    width,
                }))
                .filter((column) => column.fields.length);
            const anchor = remaining.findIndex((column) => column.fields.some((field) => field.key === target.anchor));
            if (anchor < 0) {
                return [];
            }
            const columns = remaining.map(({ width }) => ({ width, inserted: false }));
            columns.splice(anchor + Number(target.edge === 'right'), 0, {
                width: this.movingField?.width ?? 1,
                inserted: true,
            });
            const weights = formColumnWeights(columns.map((column) => column.width));
            return columns.map((column, index) => ({ ...column, width: weights[index] }));
        },
    },
    methods: {
        shareAt(column: number): number {
            return this.widths[column] / (this.widths[column] + this.widths[column + 1]);
        },
        splitWidths(column: number, share: number): number[] {
            const widths = [...this.widths];
            const pair = widths[column] + widths[column + 1];
            widths[column] = pair * share;
            widths[column + 1] = pair - widths[column];

            return widths;
        },
        startResize(event: PointerEvent, column: number) {
            if (event.button !== 0 || this.resizing) {
                return;
            }
            const handle = event.currentTarget as HTMLElement;
            const cell = handle.parentElement;
            const left = cell?.getBoundingClientRect();
            const right = cell?.nextElementSibling?.getBoundingClientRect();
            if (!left || !right || left.top !== right.top) {
                return;
            }

            const share = this.shareAt(column);
            handle.setPointerCapture(event.pointerId);
            this.resizing = {
                pointerId: event.pointerId,
                column,
                startX: event.clientX,
                startShare: share,
                pairWidth: left.width + right.width,
                share,
            };
        },
        moveResize(event: PointerEvent) {
            const resize = this.resizing;
            if (!resize || resize.pointerId !== event.pointerId) {
                return;
            }
            const delta = event.clientX - resize.startX;
            resize.share = delta === 0 ? resize.startShare : this.snapShare(resize.startShare + delta / resize.pairWidth);
        },
        finishResize(event: PointerEvent) {
            const resize = this.resizing;
            if (!resize || resize.pointerId !== event.pointerId) {
                return;
            }
            this.moveResize(event);
            if (resize.share !== resize.startShare) {
                this.$emit('resize', this.displayedWidths);
            }
            this.resizing = null;
        },
        stepResize(column: number, step: number) {
            const share = this.snapShare(this.shareAt(column) + step / widthSteps);
            this.$emit('resize', this.splitWidths(column, share));
        },
        snapShare(share: number): number {
            return Math.min(widthSteps - 1, Math.max(1, Math.round(share * widthSteps))) / widthSteps;
        },
    },
});
