/** @sw-package framework */
import { computed, ref } from 'vue';
import MtTabs from '@shopwell-ag/meteor-component-library/dist/esm/MtTabs';
import MtSegmentedControl from '@shopwell-ag/meteor-component-library/dist/esm/MtSegmentedControl';
import { useElementSize, useManualRefHistory } from '@vueuse/core';
import { isAxiosError } from 'axios';
import { changeLayout, layoutActions, locateField, placeField, visibilitySources } from '../../form-layout';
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
            return this.position && this.design ? this.design.rows[this.position.row][this.position.column] : null;
        },
        actions(): LayoutAction[] {
            return this.position && this.design ? layoutActions(this.design.rows, this.position) : [];
        },
        settings() {
            return {
                settingsComponent: this.field ? this.catalog?.controls[this.field.kind]?.settingsComponent : null,
                field: this.field,
                sources: visibilitySources(
                    this.design?.rows.flat() ?? [],
                    this.selected,
                    (field) => this.fieldType(field.kind) === 'boolean',
                ).map((field) => ({ value: field.key, label: field.label })),
                label: this.field?.label ?? this.design?.name ?? '',
                editable: this.editable,
                shared: this.position && this.design ? this.design.rows[this.position.row].length > 1 : false,
                rowAction: this.rowAction,
            };
        },
        fieldActions(): LayoutAction[] {
            return this.actions.filter((action) => ['earlier', 'later', 'remove'].includes(action));
        },
        rowAction(): LayoutAction | undefined {
            return this.actions.find((action) => action === 'join' || action === 'split');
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
            const canPair = row.length === 1 || ('field' in source && row.some((item) => item.key === source.field));
            let edge: FieldPlacement['edge'] = y < 0.5 ? 'above' : 'below';
            if (this.desktopCanvas && canPair && y > 0.2 && y < 0.8) {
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
        selectField(key: string, scroll = false) {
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
