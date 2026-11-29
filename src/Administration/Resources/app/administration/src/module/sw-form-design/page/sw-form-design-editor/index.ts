/** @sw-package framework */
import { computed, ref } from 'vue';
import MtTabs from '@shopwell-ag/meteor-component-library/dist/esm/MtTabs';
import MtSegmentedControl from '@shopwell-ag/meteor-component-library/dist/esm/MtSegmentedControl';
import { useElementSize, useManualRefHistory } from '@vueuse/core';
import { isAxiosError } from 'axios';
import { choiceOptions } from '../../choice-controls';
import {
    applyRowLayout,
    rowColumns,
    changeLayout,
    layoutActions,
    locateField,
    placeField,
    visibilitySources,
} from '../../form-layout';
import type { FieldPlacement, FormDesign, FormField, LayoutAction } from '../../form-layout';
import type { FormCatalog } from '../../service/form-design.api.service';
import template from './sw-form-design-editor.html.twig';
import './sw-form-design-editor.scss';

type DragSource = { control: string } | { field: string };

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-form-design-editor',
    template,
    components: { MtSegmentedControl, MtTabs },
    inject: ['acl', 'repositoryFactory', 'formDesignApiService'],
    mixins: [Shopwell.Mixin.getByName('notification')],
    props: {
        id: { type: String, default: null },
    },
    setup() {
        const workspace = ref<HTMLElement | null>(null);
        const { width } = useElementSize(workspace);
        const design = ref<FormDesign | null>(null);
        const history = useManualRefHistory(design, { clone: true, capacity: 20 });

        return {
            design,
            workspace,
            compact: computed(() => width.value > 0 && width.value < 900),
            remember: history.commit,
            clearHistory: history.clear,
            undo: history.undo,
            redo: history.redo,
            canUndo: history.canUndo,
            canRedo: history.canRedo,
        };
    },
    data() {
        return {
            draftId: '',
            revision: 0,
            saved: '',
            selected: '',
            dragSource: null as DragSource | null,
            dropPreview: null as FieldPlacement | 'end' | null,
            mobilePanel: null as 'fields' | 'settings' | null,
            inspectorOpen: true,
            inspectorTab: 'field',
            choosingPosition: false,
            device: 'desktop',
            libraryTab: 'palette',
            catalog: null as FormCatalog | null,
            busy: false,
            failed: false,
            loadSequence: 0,
            releaseId: '',
        };
    },
    computed: {
        desktopCanvas(): boolean {
            return !this.compact && this.device === 'desktop';
        },
        inspectorTabs() {
            return [
                { name: 'field', label: this.$t('sw-form-design.properties') },
                { name: 'layout', label: this.$t('sw-form-design.row.layout') },
            ];
        },
        selectedRow(): FormField[] {
            return this.design && this.position ? this.design.rows[this.position.row] : [];
        },
        libraryTabs() {
            return [
                { name: 'palette', label: this.$t('sw-form-design.palette') },
                { name: 'outline', label: this.$t('sw-form-design.outline') },
            ];
        },
        devices() {
            return ['desktop', 'mobile'].map((id) => ({
                id,
                iconName: id === 'desktop' ? 'regular-desktop' : 'regular-mobile',
                label: this.$t(`sw-form-design.devices.${id}`),
                isPressed: this.device === id,
                onClick: () => {
                    this.device = id;
                },
            }));
        },
        position() {
            return this.design ? locateField(this.design.rows, this.selected) : null;
        },
        field(): FormField | null {
            return this.position && this.design ? this.design.rows[this.position.row][this.position.index] : null;
        },
        actions(): LayoutAction[] {
            return this.position && this.design ? layoutActions(this.design.rows, this.position) : [];
        },
        settings() {
            const fields = this.design?.rows.flat() ?? [];
            const sources = visibilitySources(fields, this.selected).map((field) => {
                const control = this.catalog?.controls[field.kind];
                const setting = control?.visibilityOptionsSetting;
                const options = setting ? choiceOptions(field.settings, setting) : [];
                return { value: field.key, label: field.label, options, type: control?.type };
            });

            return {
                settingsComponent: this.field ? this.catalog?.controls[this.field.kind]?.settingsComponent : null,
                field: this.field,
                sources: sources.filter(
                    (source) => source.type === 'boolean' || (source.type === 'string' && source.options.length > 0),
                ),
                referencedAnswers: fields.flatMap(({ visibleWhen }) =>
                    visibleWhen?.source === this.selected && typeof visibleWhen.equals === 'string'
                        ? [visibleWhen.equals]
                        : [],
                ),
                label: this.field?.label ?? this.design?.name ?? '',
                editable: this.editable,
            };
        },
        movingField(): FormField | undefined {
            const source = this.dragSource;
            return source && 'field' in source
                ? this.design?.rows.flat().find((field) => field.key === source.field)
                : undefined;
        },
        editable(): boolean {
            return !this.busy && this.acl.can('form_design.editor');
        },
        dirty(): boolean {
            return !!this.design && this.saved !== JSON.stringify(this.design);
        },
    },
    watch: {
        id: { immediate: true, handler: 'load' },
    },
    beforeRouteLeave(this: { canLeave(): boolean }) {
        return this.canLeave();
    },
    beforeRouteUpdate(this: { canLeave(): boolean }) {
        return this.canLeave();
    },
    beforeUnmount() {
        this.loadSequence += 1;
    },
    methods: {
        canLeave(): boolean {
            return !this.dirty || (!this.busy && window.confirm(this.$t('sw-form-design.discard')));
        },
        async load() {
            this.choosingPosition = false;
            this.endDrag();
            const sequence = ++this.loadSequence;
            this.busy = true;
            this.failed = false;
            this.releaseId = '';
            this.design = null;
            this.saved = '';
            this.selected = '';
            this.revision = 0;
            this.draftId = this.id ?? Shopwell.Utils.createId();
            try {
                const [catalog, draft] = await Promise.all([
                    this.formDesignApiService.catalog(),
                    this.id
                        ? this.repositoryFactory
                              .create('form_draft')
                              .get(this.id as EntitySchema.EntityKey<'form_draft'>, Shopwell.Context.api)
                        : null,
                ]);
                if (sequence !== this.loadSequence) {
                    return;
                }
                this.catalog = catalog;
                if (draft) {
                    this.design = draft.design as FormDesign;
                    this.remember();
                    this.clearHistory();
                    this.saved = JSON.stringify(this.design);
                    this.revision = draft.revision;
                    this.releaseId = draft.publishedId ?? '';
                    this.selected = this.design.rows[0]?.[0]?.key ?? '';
                } else if (this.id) {
                    this.failed = true;
                }
            } catch {
                if (sequence === this.loadSequence) {
                    this.failed = true;
                }
            } finally {
                if (sequence === this.loadSequence) {
                    this.busy = false;
                }
            }
        },
        create(source?: FormCatalog['templates'][number]) {
            const rows =
                source?.rows.map((row) =>
                    row.map((field) => {
                        const snippet = this.catalog?.controls[field.kind]?.snippet;
                        return { ...field, label: snippet ? this.$t(snippet) : field.label };
                    }),
                ) ?? [];
            const name = source?.snippet ? this.$t(source.snippet) : source?.name;
            this.design = { name: name ?? this.$t('sw-form-design.untitled'), rows };
            this.remember();
            this.clearHistory();
            this.selected = rows[0]?.[0]?.key ?? '';
        },
        place(source: DragSource, target: FieldPlacement | 'end') {
            if (!this.design || !this.catalog || !this.editable) {
                return;
            }

            const field =
                'field' in source
                    ? this.design.rows.flat().find((item) => item.key === source.field)
                    : {
                          key: `field_${Shopwell.Utils.createId()}`,
                          kind: source.control,
                          label: this.$t(this.catalog.palette[source.control].snippet),
                          required: false,
                      };
            if (!field) {
                return;
            }
            const rows = placeField(this.design.rows, field, target);
            if (rows !== this.design.rows) {
                this.design.rows = rows;
                this.remember();
                this.selectField(field.key, true);
            }
        },
        arrange(action: LayoutAction) {
            if (!this.design || !this.position) {
                return;
            }
            const row = this.position.row;
            this.design.rows = changeLayout(this.design.rows, this.position, action);
            this.remember();
            if (action === 'remove') {
                this.selected = this.design.rows[Math.min(row, this.design.rows.length - 1)]?.[0]?.key ?? '';
            }
        },
        setRowWidths(row: FormField[], widths: number[]) {
            this.setRowLayout(
                rowColumns(row).map((column) => column.fields.length),
                widths,
            );
        },
        setRowLayout(sizes: number[], widths: number[]) {
            if (!this.editable || !this.design || !this.position) {
                return;
            }
            const row = this.selectedRow;
            const next = applyRowLayout(row, sizes, widths);
            if (next.some((field, index) => field !== row[index])) {
                this.design.rows[this.position.row] = next;
                this.remember();
            }
        },
        startDrag(event: DragEvent, source: DragSource) {
            if (!this.editable || !event.dataTransfer) {
                event.preventDefault();
                return;
            }

            this.dragSource = source;
            event.dataTransfer.effectAllowed = 'control' in source ? 'copy' : 'move';
            event.dataTransfer.setData(
                'application/x-shopwell-form-field',
                'control' in source ? source.control : source.field,
            );
        },
        previewField(event: DragEvent, field: FormField, row: FormField[]) {
            const source = this.dragSource;
            if (!source || ('field' in source && source.field === field.key)) {
                this.dropPreview = null;
                return;
            }

            const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
            const x = (event.clientX - rect.left) / rect.width;
            const y = (event.clientY - rect.top) / rect.height;
            let edge: FieldPlacement['edge'];
            if (this.desktopCanvas && row.length > 1) {
                edge = y < 0.5 ? 'before' : 'after';
            } else {
                edge = y < 0.5 ? 'above' : 'below';
            }
            if (this.desktopCanvas && y > 0.2 && y < 0.8) {
                if (x < 0.25) {
                    edge = 'left';
                } else if (x > 0.75) {
                    edge = 'right';
                }
            }
            this.previewDrop(event, { anchor: field.key, edge });
        },
        previewRowGap(event: DragEvent) {
            if (!this.dragSource) {
                return;
            }

            const body = event.currentTarget as HTMLElement;
            const next = Array.from(body.querySelectorAll<HTMLElement>('[data-first-field]')).find(
                (row) => row.getBoundingClientRect().top > event.clientY,
            );
            const anchor = next?.dataset.firstField;
            this.previewDrop(event, anchor ? { anchor, edge: 'above' } : 'end');
        },
        previewDrop(event: DragEvent, target: FieldPlacement | 'end') {
            if (!this.dragSource || !this.editable) {
                return;
            }
            event.preventDefault();
            this.dropPreview = target;
            if (event.dataTransfer) {
                event.dataTransfer.dropEffect = 'control' in this.dragSource ? 'copy' : 'move';
            }
        },
        leaveTarget(event: DragEvent) {
            if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) {
                this.dropPreview = null;
            }
        },
        drop() {
            if (this.dragSource && this.dropPreview) {
                this.place(this.dragSource, this.dropPreview);
            }
            this.endDrag();
        },
        endDrag() {
            this.dragSource = null;
            this.dropPreview = null;
        },
        choosePosition() {
            this.choosingPosition = true;
            this.mobilePanel = null;
        },
        finishPlacement(target?: FieldPlacement | 'end') {
            const key = this.selected;
            this.choosingPosition = false;
            if (target) {
                this.place({ field: key }, target);
            }
            this.mobilePanel = null;
            void this.$nextTick(() => {
                (this.$el as HTMLElement)
                    .querySelector<HTMLElement>('.sw-form-design-editor__select[aria-pressed="true"]')
                    ?.focus();
            });
        },
        selectField(key: string, scroll = false) {
            this.choosingPosition = false;
            this.inspectorOpen = true;
            this.selected = key;
            this.mobilePanel = this.compact ? 'settings' : null;
            if (scroll) {
                void this.$nextTick(() => {
                    (this.$el as HTMLElement)
                        .querySelector('[aria-pressed="true"].sw-form-design-editor__select')
                        ?.scrollIntoView({ block: 'nearest' });
                });
            }
        },
        editTitle() {
            this.choosingPosition = false;
            this.inspectorOpen = true;
            this.selected = '';
            this.mobilePanel = 'settings';
            void this.$nextTick(() =>
                (this.$el as HTMLElement)
                    .querySelector<HTMLInputElement>('.sw-form-design-editor__inspector input')
                    ?.focus(),
            );
        },
        setFieldSettings(settings: Record<string, unknown>) {
            if (this.field && this.editable) {
                this.field.settings = settings;
                this.remember();
            }
        },
        setLabel(label: string) {
            if (this.field) {
                this.field.label = label;
            } else if (this.design) {
                this.design.name = label;
            }
            this.remember();
        },
        setPlaceholder(placeholder: string) {
            if (this.field) {
                this.field.placeholder = placeholder;
                this.remember();
            }
        },
        setVisibility(condition: FormField['visibleWhen']) {
            if (this.field) {
                if (condition) {
                    this.field.visibleWhen = condition;
                } else {
                    delete this.field.visibleWhen;
                }
                this.remember();
            }
        },
        setRequired(required: boolean) {
            if (this.field) {
                this.field.required = required;
                this.remember();
            }
        },
        fieldType(kind: string) {
            return this.catalog?.controls[kind]?.type ?? 'string';
        },
        controlLabel(kind: string) {
            const palette = this.catalog?.palette;
            const control = palette?.[kind] ?? palette?.[this.fieldType(kind)];
            return control ? this.$t(control.snippet) : this.fieldType(kind);
        },
        fieldIcon(kind: string) {
            const palette = this.catalog?.palette;
            return palette?.[kind]?.icon ?? palette?.[this.fieldType(kind)]?.icon ?? 'regular-file-text';
        },
        async save() {
            if (!this.design || !this.editable) {
                return;
            }
            this.busy = true;
            try {
                this.revision = await this.formDesignApiService.save(this.draftId, this.revision, this.design);
                this.saved = JSON.stringify(this.design);
                this.createNotificationSuccess({ message: this.$t('sw-form-design.saved') });
                if (!this.id) {
                    await this.$router.replace({ name: 'sw.form.design.edit', params: { id: this.draftId } });
                }
            } catch (error) {
                this.reportFailure(error);
            } finally {
                this.busy = false;
            }
        },
        async publish() {
            if (this.busy || this.dirty || !this.revision) {
                return;
            }
            this.busy = true;
            try {
                this.releaseId = await this.formDesignApiService.publish(this.draftId, this.revision);
                this.createNotificationSuccess({
                    message: this.$t('sw-form-design.published', { revision: this.revision }),
                });
            } catch (error) {
                this.reportFailure(error);
            } finally {
                this.busy = false;
            }
        },
        reportFailure(error: unknown) {
            const status = isAxiosError(error) ? error.response?.status : null;
            this.createNotificationError({
                message: this.$t(status === 409 ? 'sw-form-design.conflict' : 'sw-form-design.saveError'),
            });
        },
    },
});
