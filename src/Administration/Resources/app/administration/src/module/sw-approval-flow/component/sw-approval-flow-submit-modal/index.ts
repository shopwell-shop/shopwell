/** @sw-package framework */
import { isAxiosError } from 'axios';
import {
    formRows,
    evaluateForm,
    formColumnWeights,
    visibleFormColumns,
    type PublishedField,
} from 'src/app/service/form-control-registry';
import { sectionRows } from 'src/app/service/form-sections';
import type { ActiveApprovalForm, ApprovalDraftForm, ApprovalFormEntry } from '../../service/approval-flow.api.service';
import template from './sw-approval-flow-submit-modal.html.twig';
import './sw-approval-flow-submit-modal.scss';

type FormLeaveAction = { kind: 'close' } | { kind: 'switch'; type: string | null };

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-approval-flow-submit-modal',
    emits: ['close', 'saved'],
    template,
    inject: ['approvalFlowApiService', 'formControlRegistry'],
    props: {
        draftId: { type: String, default: null },
        sourceId: { type: String, default: null },
    },
    data() {
        return {
            loadRevision: 0,
            entries: [] as ApprovalFormEntry[],
            entry: null as ApprovalFormEntry | null,
            form: null as ActiveApprovalForm | null,
            values: {} as Record<string, unknown>,
            initialValues: {} as Record<string, unknown>,
            pendingAction: null as FormLeaveAction | { kind: 'replace'; draft: ApprovalDraftForm } | null,
            submissionId: '',
            loading: true,
            savingAction: null as 'draft' | 'submit' | null,
            draftRevision: 0,
            draftTitle: '',
            retryDraft: false,
            uncertain: false,
            error: '',
            detail: '',
        };
    },
    computed: {
        options() {
            return this.entries
                .map((entry) => ({
                    value: entry.type,
                    label: entry.label ?? this.$t(entry.labelSnippet),
                }))
                .sort((left, right) => left.label.localeCompare(right.label));
        },
        sections() {
            const schema = this.form?.schema;
            const properties = schema?.properties;
            if (!schema || !properties) {
                return [];
            }

            const { hidden, required } = evaluateForm(schema, this.values);

            const describeField = (key: string) => {
                const field = properties[key];
                return {
                    key,
                    label: this.fieldLabel(key, field),
                    required: required.has(key),
                    placeholder: field['x-shopwell-placeholder'],
                    input: this.formControlRegistry.getInput(field),
                };
            };

            return sectionRows(formRows(schema), schema['x-shopwell-sections'])
                .map((section) => ({
                    id: section.id,
                    title: section.title,
                    rows: visibleFormColumns(schema, hidden, section.rows).map((columns) => {
                        const widths = formColumnWeights(columns.map((column) => column.width));
                        return columns.map((column, index) => ({
                            key: column.key,
                            width: widths[index],
                            fields: column.fields.map(describeField),
                        }));
                    }),
                }))
                .filter((section) => section.rows.length);
        },
        visibleFields() {
            return this.sections.flatMap((section) => section.rows.flatMap((row) => row.flatMap((column) => column.fields)));
        },
        saving(): boolean {
            return this.savingAction !== null;
        },
        canSaveDraft(): boolean {
            return (
                !!this.form &&
                !this.loading &&
                !this.saving &&
                !this.uncertain &&
                !['draftConflict', 'draftReloadError'].includes(this.error)
            );
        },
        saveDraftLabel(): string {
            if (this.pendingAction?.kind === 'switch') {
                return 'sw-approval-flow.submit.saveAndSwitch';
            }
            return this.retryDraft ? 'sw-approval-flow.submit.retryDraft' : 'sw-approval-flow.submit.saveDraft';
        },
        reloadLabel(): string {
            if (this.error === 'loadError' || this.error === 'draftReloadError') {
                return 'sw-approval-flow.general.retry';
            }
            return this.draftId ? 'sw-approval-flow.submit.reopen' : 'sw-approval-flow.submit.reload';
        },
        needsReload(): boolean {
            return this.error === 'draftConflict' || this.error === 'draftReloadError' || this.error === 'changed';
        },
        payload() {
            if (!this.form) {
                return null;
            }
            return { bindingId: this.form.bindingId, values: this.values, draftRevision: this.draftRevision };
        },
        modalWidth(): 'm' | 'l' {
            const properties = this.form?.schema.properties;
            const hasDetailRows = this.visibleFields.some(({ key }) => properties?.[key].items?.properties);
            const hasColumns = this.sections.some(({ rows }) => rows.some((columns) => columns.length > 1));
            return hasDetailRows || hasColumns ? 'l' : 'm';
        },
        unsupported(): string | undefined {
            return this.visibleFields.find((field) => !field.input)?.label;
        },
    },
    watch: {
        draftId() {
            void this.loadEntries();
        },
        sourceId: {
            immediate: true,
            handler() {
                void this.loadEntries();
            },
        },
    },
    beforeUnmount() {
        this.loadRevision += 1;
    },
    methods: {
        fieldLabel(key: string, field: PublishedField): string {
            const snippet = field['x-shopwell-label-snippet'];
            return snippet ? this.$t(snippet) : (field.title ?? key);
        },
        requestLeave(action: FormLeaveAction) {
            if (this.saving || (action.kind === 'switch' && action.type === this.entry?.type)) {
                return;
            }

            if (Shopwell.Utils.types.isEqual(this.values, this.initialValues)) {
                this.leaveForm(action);
            } else {
                this.pendingAction = action;
            }
        },
        leaveForm(action: FormLeaveAction) {
            if (action.kind === 'switch') {
                void this.selectForm(action.type);
            } else {
                this.$emit('close');
            }
        },
        async loadEntries() {
            const revision = ++this.loadRevision;
            this.loading = true;
            this.error = '';
            this.detail = '';
            this.form = null;
            this.entry = null;
            this.entries = [];
            this.savingAction = null;
            this.draftRevision = 0;
            this.draftTitle = '';
            this.retryDraft = false;
            this.values = {};
            this.initialValues = {};
            this.pendingAction = null;
            this.uncertain = false;
            try {
                if (this.draftId || this.sourceId) {
                    await this.loadExistingForm(revision);
                    return;
                }

                const entries = await this.approvalFlowApiService.availableForms();
                if (revision !== this.loadRevision) {
                    return;
                }
                this.entries = entries;
                if (this.entries.length === 1) {
                    await this.selectForm(this.entries[0].type);
                }
            } catch (error) {
                if (revision === this.loadRevision) {
                    this.error =
                        this.sourceId && isAxiosError(error) && error.response?.status === 404
                            ? 'resubmitUnavailable'
                            : 'loadError';
                }
            } finally {
                if (revision === this.loadRevision) {
                    this.loading = false;
                }
            }
        },
        async loadExistingForm(revision: number) {
            const form = this.draftId
                ? await this.approvalFlowApiService.resumeDraft(this.draftId)
                : { ...(await this.approvalFlowApiService.resubmissionForm(this.sourceId)), revision: 0, title: '' };
            if (revision === this.loadRevision) {
                this.applyExistingForm(form);
            }
        },
        applyExistingForm(form: ApprovalDraftForm) {
            this.entries = [form.entry];
            this.entry = form.entry;
            this.form = form;
            this.values = form.values;
            this.initialValues = Shopwell.Utils.object.cloneDeep(form.values);
            this.draftRevision = form.revision;
            this.draftTitle = form.title;
            this.submissionId = this.draftId ?? Shopwell.Utils.createId();
            this.pendingAction = null;
            this.error = '';
            this.detail = '';
        },
        async reloadForm() {
            if (!this.draftId || !this.form) {
                await this.loadEntries();
                return;
            }

            const revision = ++this.loadRevision;
            this.loading = true;
            try {
                const draft = await this.approvalFlowApiService.resumeDraft(this.draftId);
                if (revision === this.loadRevision && !this.pendingAction) {
                    this.error = 'draftConflict';
                    this.pendingAction = { kind: 'replace', draft };
                }
            } catch {
                if (revision === this.loadRevision) {
                    this.error = 'draftReloadError';
                }
            } finally {
                if (revision === this.loadRevision) {
                    this.loading = false;
                }
            }
        },
        async selectForm(type: string | null) {
            const revision = ++this.loadRevision;
            const entry = this.entries.find((item) => item.type === type);
            this.entry = entry ?? null;
            this.form = null;
            this.values = {};
            this.initialValues = {};
            this.pendingAction = null;
            this.error = '';
            this.detail = '';
            this.uncertain = false;
            if (!entry) {
                return;
            }

            this.loading = true;
            try {
                const form = await this.approvalFlowApiService.activeForm(entry);
                if (revision !== this.loadRevision) {
                    return;
                }
                this.form = form;
                this.submissionId = Shopwell.Utils.createId();
            } catch (error) {
                if (revision !== this.loadRevision) {
                    return;
                }
                this.error =
                    isAxiosError(error) && [404, 409].includes(error.response?.status ?? 0) ? 'changed' : 'loadError';
            } finally {
                if (revision === this.loadRevision) {
                    this.loading = false;
                }
            }
        },
        updateValue(key: string, value: unknown) {
            if (value === null || value === undefined || value === '') {
                delete this.values[key];
            } else {
                this.values[key] = value;
            }
            if (this.form) {
                for (const field of evaluateForm(this.form.schema, this.values).hidden) {
                    delete this.values[field];
                }
            }
            this.error = '';
            this.detail = '';
        },
        showSubmissionError(error: unknown) {
            const response = isAxiosError<{ errors?: { detail?: string; code?: string }[] }>(error)
                ? error.response
                : undefined;
            const issue = response?.data?.errors?.[0];
            this.uncertain = !response || response.status >= 500;
            if (this.uncertain) {
                this.error = 'retrySubmission';
            } else if (issue?.code === 'FORM__REVISION_CONFLICT') {
                this.error = 'draftConflict';
            } else if (response?.status === 409 || response?.status === 404) {
                this.error = 'changed';
            } else {
                this.error = 'invalid';
                this.detail = issue?.detail ?? '';
            }
        },
        async saveDraft() {
            if (!this.payload || !this.entry || !this.canSaveDraft) {
                return;
            }
            const revision = this.loadRevision;
            this.savingAction = 'draft';
            this.error = '';
            this.detail = '';
            try {
                await this.approvalFlowApiService.saveDraft(this.entry, this.submissionId, this.payload);
            } catch (error) {
                if (revision !== this.loadRevision) {
                    return;
                }
                const status = isAxiosError(error) ? error.response?.status : undefined;
                this.pendingAction = null;
                this.retryDraft = !status || status >= 500;
                this.error = status === 409 ? 'draftConflict' : 'draftSaveError';
                return;
            } finally {
                if (revision === this.loadRevision) {
                    this.savingAction = null;
                }
            }

            if (revision !== this.loadRevision) {
                return;
            }
            this.$emit('saved');
            if (this.pendingAction?.kind === 'switch') {
                await this.selectForm(this.pendingAction.type);
                return;
            }

            this.$emit('close');
            if (this.$route.name !== 'sw.approval.flow.drafts') {
                await this.$router.push({ name: 'sw.approval.flow.drafts' });
            }
        },
        validateAnswers(): boolean {
            const missing = this.visibleFields.filter((field) => field.required && !Object.hasOwn(this.values, field.key));
            if (missing.length) {
                this.error = 'required';
                this.detail = missing.map((field) => field.label).join(', ');
                return false;
            }
            for (const field of this.visibleFields) {
                const issue = field.input?.getError?.(this.values[field.key]);
                if (issue) {
                    this.error = 'invalid';
                    this.detail = this.$t(issue.snippet, issue.params);
                    return false;
                }
            }
            return true;
        },
        async submit() {
            if (!this.payload || !this.entry || this.saving || this.unsupported || this.retryDraft || this.needsReload) {
                return;
            }
            if (!this.validateAnswers()) {
                return;
            }
            const revision = this.loadRevision;
            this.savingAction = 'submit';
            this.error = '';
            this.detail = '';
            try {
                const receipt = await this.approvalFlowApiService.submitForm(this.entry, this.submissionId, this.payload);
                if (revision === this.loadRevision) {
                    this.$emit('close');
                    await this.$router.push({
                        name: 'sw.approval.flow.detail',
                        params: { id: receipt.requestId },
                        query: { view: 'started' },
                    });
                }
            } catch (error) {
                if (revision === this.loadRevision) {
                    this.showSubmissionError(error);
                }
            } finally {
                if (revision === this.loadRevision) {
                    this.savingAction = null;
                }
            }
        },
    },
});
