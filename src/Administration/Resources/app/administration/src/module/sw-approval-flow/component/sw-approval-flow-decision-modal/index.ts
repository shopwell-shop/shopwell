/** @sw-package framework */
import type { PropType } from 'vue';
import type { HttpError } from 'src/core/factory/http-client.types';
import type {
    ApprovalDecision,
    ApprovalDetail,
    ApprovalReturn,
    ApprovalTaskAction,
    ApprovalTaskAssignment,
} from '../../approval-flow.types';
import template from './sw-approval-flow-decision-modal.html.twig';
import './sw-approval-flow-decision-modal.scss';

type TaskCommand = ApprovalDecision | ApprovalReturn | ApprovalTaskAssignment;
type TaskActionInput =
    | Pick<ApprovalDecision, 'outcome' | 'reason'>
    | Pick<ApprovalReturn, 'targetExecutionId' | 'reason'>
    | Pick<ApprovalTaskAssignment, 'assigneeId' | 'reason'>;
type ReturnStep = Pick<ApprovalDetail['executions'][number], 'id' | 'diagramId' | 'nodeId'> & { label: string };
type TargetOption = { value: string; label: string };
type SubmissionFailure = 'conflict' | 'forbidden' | 'unavailable' | 'retryError';

const submissionFailures: Partial<Record<number, SubmissionFailure>> = {
    400: 'unavailable',
    401: 'forbidden',
    403: 'forbidden',
    404: 'unavailable',
    409: 'conflict',
    422: 'unavailable',
};

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-approval-flow-decision-modal',
    template,
    inject: ['approvalFlowApiService'],
    emits: ['close', 'completed', 'refresh'],
    props: {
        instanceId: { type: String, required: true },
        taskId: { type: String, required: true },
        nodeLabel: { type: String, required: true },
        expectedVersion: { type: Number, required: true },
        action: { type: String as PropType<ApprovalTaskAction>, required: true },
        steps: { type: Array as PropType<ReturnStep[]>, default: () => [] },
        allowPostApproval: { type: Boolean, default: false },
    },
    data(): {
        reason: string;
        addReviewer: boolean;
        command: TaskCommand | null;
        targetId: string | null;
        targetOptions: TargetOption[];
        searchRevision: number;
        reviewerSearchFailed: boolean;
        isLoadingTargets: boolean;
        isSubmitting: boolean;
        isActive: boolean;
        failure: SubmissionFailure | null;
    } {
        return {
            reason: '',
            addReviewer: false,
            command: null,
            targetId: null,
            targetOptions: [],
            searchRevision: 0,
            reviewerSearchFailed: false,
            isLoadingTargets: false,
            isSubmitting: false,
            isActive: true,
            failure: null,
        };
    },
    computed: {
        isReturn(): boolean {
            return this.action === 'return';
        },
        showPostApprovalOption(): boolean {
            return this.action === 'approved' && this.allowPostApproval;
        },
        needsReviewer(): boolean {
            return this.action === 'transfer' || this.action === 'addSign' || this.addReviewer;
        },
        needsTarget(): boolean {
            return this.isReturn || this.needsReviewer;
        },
        actionInput(): TaskActionInput | null {
            if (!this.needsTarget && (this.action === 'approved' || this.action === 'rejected')) {
                return { outcome: this.action, reason: this.reason };
            }

            const reason = this.reason.trim();
            if (!this.targetId || !reason) {
                return null;
            }

            return this.isReturn ? { targetExecutionId: this.targetId, reason } : { assigneeId: this.targetId, reason };
        },
        canSubmit(): boolean {
            return !this.isSubmitting && this.actionInput !== null;
        },
        canRetry(): boolean {
            return this.failure === 'retryError';
        },
    },
    mounted() {
        if (this.needsTarget) {
            void this.loadTargets();
        }
    },
    beforeUnmount() {
        this.isActive = false;
    },
    methods: {
        onPostApprovalChange(enabled: boolean): void {
            this.searchRevision += 1;
            this.reviewerSearchFailed = false;
            this.addReviewer = enabled;
            this.targetId = null;
            if (enabled && !this.targetOptions.length && !this.isLoadingTargets) {
                void this.loadTargets();
            }
        },
        async loadTargets(): Promise<void> {
            this.isLoadingTargets = true;
            try {
                const options = this.needsReviewer
                    ? await this.searchReviewers({ searchTerm: '' })
                    : await this.findReturnOptions();
                if (this.isActive && options) {
                    this.targetOptions = options;
                }
            } catch {
                if (this.isActive) {
                    this.failure = 'unavailable';
                }
            } finally {
                if (this.isActive) {
                    this.isLoadingTargets = false;
                }
            }
        },
        async findReturnOptions(): Promise<TargetOption[]> {
            const targets = await this.approvalFlowApiService.returnTargets(this.instanceId, this.taskId);
            const stepsById = new Map(this.steps.map((step) => [step.id, step]));
            const options = targets.map(({ executionId, sequence }) => {
                const step = stepsById.get(executionId);
                const position = this.$t('sw-approval-flow.detail.step', { number: sequence });
                return { value: executionId, label: step?.label ?? position, position, step };
            });

            return options.map((option) => {
                const { value, label, position, step } = option;
                if (!step || label === position) {
                    return { value, label };
                }

                const sameName = options.some((other) => other !== option && other.label === label);
                const repeated = this.steps.some(
                    (other) => other.id !== value && other.diagramId === step.diagramId && other.nodeId === step.nodeId,
                );

                return { value, label: sameName || repeated ? `${label} · ${position}` : label };
            });
        },
        async findReviewerOptions(term: string): Promise<TargetOption[]> {
            const candidates = await this.approvalFlowApiService.transferCandidates(this.instanceId, this.taskId, term);
            return candidates.map(({ id, name, username }) => ({
                value: id,
                label: `${name} · ${username}`,
                name,
                username,
            }));
        },
        async searchReviewers({ searchTerm }: { searchTerm: string }): Promise<TargetOption[] | undefined> {
            const revision = ++this.searchRevision;
            this.reviewerSearchFailed = false;
            try {
                const options = await this.findReviewerOptions(searchTerm);
                if (this.isActive && revision === this.searchRevision) {
                    return options;
                }
            } catch (error) {
                if (this.isActive && revision === this.searchRevision && !this.command) {
                    const status = (error as HttpError | null)?.response?.status;
                    const failure = submissionFailures[status ?? 0];
                    if (failure) {
                        this.failure = failure;
                    } else {
                        this.reviewerSearchFailed = true;
                    }
                }
            }

            return undefined;
        },
        rememberTarget(option: TargetOption): void {
            if (!this.targetOptions.some((target) => target.value === option.value)) {
                this.targetOptions = [...this.targetOptions, option];
            }
        },
        submitCommand(command: TaskCommand): Promise<unknown> {
            if ('assigneeId' in command) {
                if (this.addReviewer) {
                    return this.approvalFlowApiService.approveAndAddSign(this.instanceId, this.taskId, command);
                }
                if (this.action === 'addSign') {
                    return this.approvalFlowApiService.addSign(this.instanceId, this.taskId, command);
                }

                return this.approvalFlowApiService.transferTask(this.instanceId, this.taskId, command);
            }
            if ('targetExecutionId' in command) {
                return this.approvalFlowApiService.returnTask(this.instanceId, this.taskId, command);
            }

            return this.approvalFlowApiService.decide(this.instanceId, this.taskId, command);
        },
        async submit(): Promise<void> {
            const input = this.actionInput;
            if (this.isSubmitting || input === null) {
                return;
            }
            // A lost response must replay the original command, including its version and inputs.
            this.command ??= {
                commandId: Shopwell.Utils.createId(),
                expectedVersion: this.expectedVersion,
                ...input,
            };
            this.isSubmitting = true;
            this.failure = null;
            try {
                await this.submitCommand(this.command);
                if (this.isActive) {
                    this.$emit('completed');
                }
            } catch (error) {
                if (!this.isActive) {
                    return;
                }
                const status = (error as HttpError | null)?.response?.status;
                this.failure = submissionFailures[status ?? 0] ?? 'retryError';
            } finally {
                if (this.isActive) {
                    this.isSubmitting = false;
                }
            }
        },
        close(): void {
            if (!this.isSubmitting) {
                this.$emit(this.command ? 'refresh' : 'close');
            }
        },
    },
});
