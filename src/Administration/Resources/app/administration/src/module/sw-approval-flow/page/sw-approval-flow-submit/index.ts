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
import type { ActiveApprovalForm, ApprovalFormEntry } from '../../service/approval-flow.api.service';
import template from './sw-approval-flow-submit.html.twig';
import './sw-approval-flow-submit.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-approval-flow-submit',
    template,
    inject: ['approvalFlowApiService', 'formControlRegistry'],
    data() {
        return {
            entries: [] as ApprovalFormEntry[],
            entry: null as ApprovalFormEntry | null,
            form: null as ActiveApprovalForm | null,
            values: {} as Record<string, unknown>,
            submissionId: '',
            loading: true,
            saving: false,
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
        unsupported(): string | undefined {
            return this.visibleFields.find((field) => !field.input)?.label;
        },
    },
    created() {
        void this.loadEntries();
    },
    methods: {
        fieldLabel(key: string, field: PublishedField): string {
            const snippet = field['x-shopwell-label-snippet'];
            return snippet ? this.$t(snippet) : (field.title ?? key);
        },
        async loadEntries() {
            this.loading = true;
            this.error = '';
            this.detail = '';
            this.form = null;
            this.entry = null;
            this.entries = [];
            try {
                this.entries = await this.approvalFlowApiService.availableForms();
                if (this.entries.length === 1) {
                    await this.selectForm(this.entries[0].type);
                }
            } catch {
                this.error = 'loadError';
            } finally {
                this.loading = false;
            }
        },
        async selectForm(type: string) {
            const entry = this.entries.find((item) => item.type === type);
            this.entry = entry ?? null;
            this.form = null;
            this.values = {};
            this.error = '';
            this.detail = '';
            this.uncertain = false;
            if (!entry) {
                return;
            }

            this.loading = true;
            try {
                this.form = await this.approvalFlowApiService.activeForm(entry);
                this.submissionId = Shopwell.Utils.createId();
            } catch (error) {
                this.error =
                    isAxiosError(error) && [404, 409].includes(error.response?.status ?? 0) ? 'changed' : 'loadError';
            } finally {
                this.loading = false;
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
            const response = isAxiosError<{ errors?: { detail?: string }[] }>(error) ? error.response : undefined;
            this.uncertain = !response || response.status >= 500;
            if (this.uncertain) {
                this.error = 'retrySubmission';
            } else if (response?.status === 409 || response?.status === 404) {
                this.error = 'changed';
            } else {
                this.error = 'invalid';
                this.detail = response?.data?.errors?.[0]?.detail ?? '';
            }
        },
        async submit() {
            if (!this.form || !this.entry || this.saving || this.unsupported || this.error === 'changed') {
                return;
            }
            const missing = this.visibleFields.filter((field) => field.required && !Object.hasOwn(this.values, field.key));
            if (missing.length) {
                this.error = 'required';
                this.detail = missing.map((field) => field.label).join(', ');
                return;
            }
            for (const field of this.visibleFields) {
                const issue = field.input?.getError?.(this.values[field.key]);
                if (issue) {
                    this.error = 'invalid';
                    this.detail = this.$t(issue.snippet, issue.params);
                    return;
                }
            }
            this.saving = true;
            this.error = '';
            this.detail = '';
            try {
                const receipt = await this.approvalFlowApiService.submitForm(
                    this.entry,
                    this.submissionId,
                    this.form.bindingId,
                    this.values,
                );
                await this.$router.replace({ name: 'sw.approval.flow.detail', params: { id: receipt.requestId } });
            } catch (error) {
                this.showSubmissionError(error);
            } finally {
                this.saving = false;
            }
        },
    },
});
