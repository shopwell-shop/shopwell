/** @sw-package framework */
import { approvalInboxViews } from '../../approval-inbox-views';
import useNotification from 'src/app/composables/use-notification';
import type { HttpError } from 'src/core/factory/http-client.types';
import type { ApprovalDetail, ApprovalOutcome, FormValue } from '../../approval-flow.types';
import { approvalDecisionModal, type ApprovalTaskMenuAction } from '../../approval-task-actions';
import type { HistoryNode } from '../../component/sw-approval-flow-history-line';
import template from './sw-approval-flow-detail.html.twig';
import './sw-approval-flow-detail.scss';

type DecisionTask = { id: string; label: string; isAdditionalReview: boolean };

type TaskActionTarget = {
    component: string;
    props: {
        instanceId: string;
        taskId: string;
        nodeLabel: string;
        expectedVersion: number;
        action: string;
        steps?: HistoryNode[];
        allowPostApproval?: boolean;
    };
};

type FormRow = { path: string; value: FormValue; component?: string };

type HistoryEntry = {
    key: string;
    assigneeId?: string;
    label: string;
    node?: HistoryNode;
    target?: HistoryNode;
    reason: string | null;
    recordedAt: string | null;
    aggregateVersion: number;
};

function hasNestedFields(value: FormValue): value is Record<string, FormValue> {
    const { isPlainObject, isEmpty } = Shopwell.Utils.types;
    return isPlainObject(value) && !isEmpty(value);
}

function collectFormRows(form: Record<string, FormValue>, readerFor: (path: string) => string | undefined): FormRow[] {
    const rows: FormRow[] = [];

    function visit(fields: Record<string, FormValue>, prefix: string): void {
        for (const [key, value] of Object.entries(fields)) {
            const path = `${prefix}.${key}`;
            const component = readerFor(path);

            if (!component && hasNestedFields(value)) {
                visit(value, path);
            } else {
                rows.push({ path, value, component });
            }
        }
    }

    visit(form, 'form');
    return rows;
}

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-approval-flow-detail',
    template,
    inject: [
        'approvalDesignerService',
        'approvalFlowApiService',
        'formControlRegistry',
        'acl',
    ],
    props: {
        requestId: { type: String, required: true },
        taskId: { type: String, required: false, default: null },
    },
    data(): {
        detail: ApprovalDetail | null;
        isLoading: boolean;
        remindingRequestId: string | null;
        reminderTime: string;
        loadError: string | null;
        loadRevision: number;
        decisionTarget: TaskActionTarget | null;
        decisionSaved: boolean;
        submissionOpen: boolean;
        withdrawalOpen: boolean;
    } {
        return {
            detail: null,
            isLoading: false,
            remindingRequestId: null,
            reminderTime: '',
            loadError: null,
            loadRevision: 0,
            decisionTarget: null,
            decisionSaved: false,
            submissionOpen: false,
            withdrawalOpen: false,
        };
    },
    metaInfo() {
        return { title: this.$createTitle() };
    },
    computed: {
        canRemind(): boolean {
            return (
                !this.taskId &&
                this.detail?.request.status === 'running' &&
                this.detail.request.initiatorId === Shopwell.Store.get('session').currentUser?.id &&
                this.detail.tasks.some((task) => task.status === 'pending')
            );
        },
        actionableTasks() {
            const userId = Shopwell.Store.get('session').currentUser?.id;
            if (!this.detail || this.detail.request.status !== 'running' || !this.acl.can('approval_flow.editor')) {
                return [];
            }
            const tasks = this.steps.flatMap((step) =>
                step.tasks
                    .filter((task) => task.status === 'pending' && task.assigneeId === userId)
                    .map((task) => ({
                        id: task.id,
                        execution: step,
                        label: step.label,
                        sequence: step.sequence,
                        dueAt: task.dueAt,
                        isAdditionalReview: task.blockedTaskId !== null || task.afterTaskId !== null,
                    })),
            );

            return tasks
                .filter((task) => !this.taskId || task.id === this.taskId)
                .map((task) => {
                    const sameName = tasks.some((other) => other.sequence !== task.sequence && other.label === task.label);
                    if (!sameName) {
                        return task;
                    }

                    const step = this.$t('sw-approval-flow.detail.step', { number: task.sequence });
                    return task.label === step ? task : { ...task, label: `${task.label} · ${step}` };
                });
        },
        backRoute() {
            const { view, ...query } = this.$route.query;
            const inbox =
                typeof view === 'string' && ['done', 'started', ...approvalInboxViews.participants()].includes(view)
                    ? view
                    : 'todo';
            return { ...approvalInboxViews.route(inbox), query };
        },
        formRows() {
            if (!this.detail) {
                return [];
            }
            const labels = this.detail.formLabels;
            const rows = collectFormRows(this.detail.form, (path) => {
                const control = labels[path]?.control;
                return control ? this.formControlRegistry.getReader(control) : undefined;
            });
            return rows.map((row) => {
                const label = labels[row.path];
                return {
                    ...row,
                    readerProps: label?.columns ? { columns: label.columns } : undefined,
                    selectedLabels: label?.selectedLabels,
                    label:
                        label?.labelSnippet && this.$te(label.labelSnippet)
                            ? this.$t(label.labelSnippet)
                            : (label?.title ?? row.path),
                };
            });
        },
        formSections() {
            const byKey = new Map<string, typeof this.formRows>();
            for (const row of this.formRows) {
                const key = row.path.split('.')[1];
                const items = byKey.get(key) ?? [];
                items.push(row);
                byKey.set(key, items);
            }
            const sections = (this.detail?.formSections ?? []).map(({ id, title, fields }) => ({
                id,
                title,
                rows: fields.flatMap((key) => {
                    const rows = byKey.get(key) ?? [];
                    byKey.delete(key);
                    return rows;
                }),
            }));
            const remaining = Array.from(byKey.values()).flat();
            return [...sections, { id: '', title: '', rows: remaining }].filter((section) => section.rows.length);
        },
        history(): HistoryEntry[] {
            if (!this.detail) {
                return [];
            }
            const stepsById = new Map(this.steps.map((step) => [step.id, step]));
            const tasks = new Map(
                this.steps.flatMap((step) =>
                    step.tasks.map((task) => [task.id, { step, assigneeId: task.assigneeId }] as const),
                ),
            );
            const opinions = this.detail.decisions.map((decision) => ({
                key: `decision-${decision.taskId}`,
                assigneeId: decision.assigneeId,
                node: tasks.get(decision.taskId)?.step,
                label: this.$t(`sw-approval-flow.detail.opinions.${decision.decision}`),
                reason: decision.reason,
                recordedAt: decision.decidedAt,
                aggregateVersion: decision.aggregateVersion,
            }));
            const returns = this.detail.returns.map((returned) => ({
                key: `return-${returned.taskId}`,
                assigneeId: tasks.get(returned.taskId)?.assigneeId,
                node: tasks.get(returned.taskId)?.step,
                target: stepsById.get(returned.targetExecutionId),
                label: this.$t('sw-approval-flow.detail.returned'),
                reason: returned.reason,
                recordedAt: returned.returnedAt,
                aggregateVersion: returned.aggregateVersion,
            }));
            const transfers = this.detail.transfers.map((transfer) => ({
                key: `transfer-${transfer.taskId}`,
                assigneeId: tasks.get(transfer.taskId)?.assigneeId,
                node: tasks.get(transfer.taskId)?.step,
                label: this.$t('sw-approval-flow.detail.transferredTo', {
                    name: this.personName(tasks.get(transfer.replacementTaskId)?.assigneeId),
                }),
                reason: transfer.reason,
                recordedAt: transfer.transferredAt,
                aggregateVersion: transfer.aggregateVersion,
            }));
            const addSigns = this.detail.addSigns.map((entry) => ({
                key: `add-sign-${entry.addedTaskId}`,
                assigneeId: tasks.get(entry.taskId)?.assigneeId,
                node: tasks.get(entry.taskId)?.step,
                label: this.$t(
                    entry.position === 'after'
                        ? 'sw-approval-flow.detail.addedPostSigner'
                        : 'sw-approval-flow.detail.addedSigner',
                    {
                        name: this.personName(tasks.get(entry.addedTaskId)?.assigneeId),
                    },
                ),
                reason: entry.position === 'after' ? null : entry.reason,
                recordedAt: entry.addedAt,
                aggregateVersion: entry.aggregateVersion,
            }));
            const history: HistoryEntry[] = [
                ...opinions,
                ...returns,
                ...transfers,
                ...addSigns,
            ];
            const withdrawal = this.detail.withdrawal;
            if (withdrawal) {
                history.push({
                    key: 'withdrawal',
                    assigneeId: this.detail.request.initiatorId,
                    label: this.$t('sw-approval-flow.status.withdrawn'),
                    reason: withdrawal.reason,
                    recordedAt: withdrawal.withdrawnAt,
                    aggregateVersion: withdrawal.aggregateVersion,
                });
            }
            return history.sort((first, second) => first.aggregateVersion - second.aggregateVersion);
        },
        steps() {
            if (!this.detail) {
                return [];
            }
            const tasks = new Map<string, ApprovalDetail['tasks']>();
            for (const task of this.detail.tasks) {
                const group = tasks.get(task.executionId);
                if (group) {
                    group.push(task);
                } else {
                    tasks.set(task.executionId, [task]);
                }
            }
            const taskActions = new Map<string, 'returned' | 'transferred'>();
            for (const { taskId } of this.detail.returns) {
                taskActions.set(taskId, 'returned');
            }
            for (const { taskId } of this.detail.transfers) {
                taskActions.set(taskId, 'transferred');
            }
            const namesByDiagram = new Map(
                this.detail.diagrams.map((diagram) => [
                    diagram.id,
                    new Map(diagram.nodes.map((node) => [node.id, node.name])),
                ]),
            );
            const requestStatus = this.detail.request.status;
            return this.detail.executions.map((execution) => {
                const active = execution.status !== 'completed' && execution.status !== 'cancelled';
                const current = active && requestStatus === 'running';
                let status = `sw-approval-flow.executionStatus.${execution.status}`;
                const reviewers = (tasks.get(execution.id) ?? []).map((task) => {
                    const action = taskActions.get(task.id);

                    return {
                        ...task,
                        name: this.personName(task.assigneeId),
                        status: action ?? task.status,
                        statusLabel: this.$t(
                            action ? `sw-approval-flow.detail.${action}` : `sw-approval-flow.taskStatus.${task.status}`,
                        ),
                    };
                });
                if (reviewers.some((task) => task.status === 'returned')) {
                    status = 'sw-approval-flow.detail.returned';
                } else if (active && requestStatus === 'suspended') {
                    status = 'sw-approval-flow.status.suspended';
                } else if (execution.status === 'completed' && execution.outcome) {
                    status = `sw-approval-flow.status.${execution.outcome}`;
                }
                return {
                    ...execution,
                    label:
                        namesByDiagram.get(execution.diagramId)?.get(execution.nodeId) ??
                        this.$t('sw-approval-flow.detail.step', { number: execution.sequence }),
                    current,
                    statusLabel: this.$t(status),
                    tasks: reviewers,
                };
            });
        },
    },
    created() {
        this.$watch(
            () => this.detail?.nextReminderAt,
            (deadline, _, onCleanup) => {
                this.reminderTime = '';
                const remaining = deadline ? Date.parse(deadline) - Date.now() : 0;
                if (!deadline || remaining <= 0) {
                    return;
                }
                this.reminderTime = Shopwell.Utils.format.date(deadline, {
                    year: undefined,
                    month: undefined,
                    day: undefined,
                    hour: '2-digit',
                    minute: '2-digit',
                });
                const timer = window.setTimeout(() => {
                    this.reminderTime = '';
                }, remaining);
                onCleanup(() => window.clearTimeout(timer));
            },
        );
        this.$watch(
            () => [this.requestId, this.taskId],
            () => {
                this.decisionTarget = null;
                this.decisionSaved = false;
                this.submissionOpen = false;
                this.withdrawalOpen = false;
                void this.loadDetail();
            },
            { immediate: true },
        );
    },
    beforeUnmount() {
        this.loadRevision += 1;
    },
    methods: {
        async remindApprovers() {
            const requestId = this.requestId;
            if (this.remindingRequestId === requestId || this.reminderTime) {
                return;
            }
            this.remindingRequestId = requestId;
            const notifications = useNotification();
            try {
                const { status, nextReminderAt } = await this.approvalFlowApiService.remind(requestId);
                if (requestId !== this.requestId || !this.detail) {
                    return;
                }
                this.detail.nextReminderAt = nextReminderAt;
                const message = this.$t(`sw-approval-flow.reminder.${status}`);
                if (status === 'sent') {
                    notifications.createNotificationSuccess({ message });
                } else {
                    notifications.createNotificationInfo({ message });
                }
                if (status === 'noPending') {
                    await this.loadDetail();
                }
            } catch {
                if (requestId === this.requestId) {
                    notifications.createNotificationError({ message: this.$t('sw-approval-flow.reminder.failed') });
                }
            } finally {
                if (this.remindingRequestId === requestId) {
                    this.remindingRequestId = null;
                }
            }
        },
        openDecision(task: DecisionTask, action: ApprovalOutcome | ApprovalTaskMenuAction): void {
            if (!this.detail) {
                return;
            }
            const component = typeof action === 'string' ? approvalDecisionModal : action.modalComponent;
            this.decisionSaved = false;
            this.decisionTarget = {
                component,
                props: {
                    instanceId: this.detail.request.instanceId,
                    taskId: task.id,
                    nodeLabel: task.label,
                    expectedVersion: this.detail.request.aggregateVersion,
                    action: typeof action === 'string' ? action : action.id,
                    ...(component === approvalDecisionModal ? { steps: this.steps } : {}),
                    ...(action === 'approved' ? { allowPostApproval: !task.isAdditionalReview } : {}),
                },
            };
        },
        onDecisionCompleted(): void {
            this.decisionTarget = null;
            this.decisionSaved = true;
            void this.loadDetail();
        },
        refreshAfterDecision(): void {
            this.decisionTarget = null;
            void this.loadDetail();
        },
        reloadAfterWithdrawal(): void {
            this.withdrawalOpen = false;
            void this.loadDetail();
        },
        async loadDetail(): Promise<void> {
            const revision = ++this.loadRevision;
            this.detail = null;
            this.isLoading = true;
            this.loadError = null;
            try {
                const detail = await this.approvalFlowApiService.detail(this.requestId);
                if (revision === this.loadRevision) {
                    this.detail = detail;
                }
            } catch (error) {
                if (revision !== this.loadRevision) {
                    return;
                }
                const status = (error as HttpError | null)?.response?.status;
                this.loadError = status === 404 ? 'notFound' : status === 403 ? 'forbidden' : 'loadError';
            } finally {
                if (revision === this.loadRevision) {
                    this.isLoading = false;
                }
            }
        },
        personName(id?: string): string {
            if (!id || !this.detail || this.detail.participantNames[id] === undefined) {
                return this.$t('sw-approval-flow.general.deletedUser');
            }

            const name = this.detail.participantNames[id];
            const username = this.detail.participantUsernames[id];
            return username ? `${name} · ${username}` : name;
        },
        date(value: string | null): string {
            return value
                ? Shopwell.Utils.format.date(value, { hour: '2-digit', minute: '2-digit' })
                : this.$t('sw-approval-flow.general.notAvailable');
        },
        formValue(value: FormValue): string {
            if (value === null) {
                return this.$t('sw-approval-flow.detail.notFilled');
            }
            if (typeof value === 'boolean') {
                return this.$t(`global.default.${value ? 'yes' : 'no'}`);
            }
            return typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value);
        },
    },
});
