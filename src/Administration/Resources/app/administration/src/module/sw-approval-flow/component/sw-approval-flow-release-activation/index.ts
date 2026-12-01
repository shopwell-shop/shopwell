/** @sw-package framework */
import { approvalEntryLabel } from '../../designer/approval-design-graph';
import { shallowRef, type PropType } from 'vue';
import type { HttpError } from 'src/core/factory/http-client.types';
import type {
    ApprovalBusinessDescriptor,
    ApprovalDesignCatalog,
    ApprovalDesignGraph,
} from '../../approval-flow-design.types';
import template from './sw-approval-flow-release-activation.html.twig';
import './sw-approval-flow-release-activation.scss';

type ActiveRelease = {
    releaseId: string;
    revision: number;
    graph: ApprovalDesignGraph;
    businessVersion: string;
};

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-approval-flow-release-activation',
    template,
    inject: ['repositoryFactory', 'approvalFlowDesignApiService'],
    emits: ['close', 'activated'],
    props: {
        release: { type: Object as PropType<Entity<'approval_flow_release'>>, required: true },
        catalog: { type: Object as PropType<ApprovalDesignCatalog>, default: null },
        businessTypes: { type: Array as PropType<ApprovalBusinessDescriptor[]>, required: true },
    },
    setup() {
        return { active: shallowRef<ActiveRelease | null>(null) };
    },
    data() {
        return {
            businessKey: this.businessTypes[0]?.key ?? '',
            head: null as Entity<'approval_flow_binding_head'> | null,
            isLoading: false,
            isActivating: false,
            loadError: false,
            activationError: '',
            conflict: false,
        };
    },
    computed: {
        business() {
            return this.businessTypes.find((business) => business.key === this.businessKey) ?? this.businessTypes[0];
        },
        businessOptions() {
            return this.businessTypes.map((business) => ({
                value: business.key,
                label: approvalEntryLabel(business, (key) => (this.$te(key) ? this.$t(key) : undefined)),
            }));
        },
        graph(): ApprovalDesignGraph {
            return JSON.parse(this.release.graphJson) as ApprovalDesignGraph;
        },
        reviewHeading(): string {
            if (!this.active) {
                return this.$t('sw-approval-flow.review.firstActivation', { revision: this.release.draftRevision });
            }

            const before = this.active;
            const sameRevision = before.revision === this.release.draftRevision && before.releaseId !== this.release.id;
            return this.$t('sw-approval-flow.review.activationVersions', {
                before: sameRevision ? before.revision + ' · ' + before.releaseId.slice(0, 8) : before.revision,
                after: sameRevision
                    ? this.release.draftRevision + ' · ' + this.release.id.slice(0, 8)
                    : this.release.draftRevision,
            });
        },
        isActive(): boolean {
            return this.active?.releaseId === this.release.id && this.active.businessVersion === this.business?.version;
        },
    },
    watch: {
        'business.type': {
            immediate: true,
            handler() {
                void this.loadBinding();
            },
        },
    },
    methods: {
        async loadBinding(): Promise<void> {
            const type = this.business?.type;
            if (!type) {
                return;
            }
            this.isLoading = true;
            this.loadError = false;
            this.activationError = '';
            this.conflict = false;

            try {
                const headCriteria = new Shopwell.Data.Criteria(1, 1);
                headCriteria.addFilter(Shopwell.Data.Criteria.equals('businessType', type));
                headCriteria.addIncludes({
                    approval_flow_binding_head: [
                        'id',
                        'latestRevision',
                        'activeRevision',
                        'version',
                    ],
                });
                const heads = await this.repositoryFactory.create('approval_flow_binding_head').search(headCriteria);
                const head = heads.first();
                const active = head?.activeRevision == null ? null : await this.loadActiveRelease(type, head.activeRevision);
                if (type === this.business?.type) {
                    this.head = head;
                    this.active = active;
                }
            } catch {
                if (type === this.business?.type) {
                    this.loadError = true;
                }
            } finally {
                if (type === this.business?.type) {
                    this.isLoading = false;
                }
            }
        },
        async loadActiveRelease(businessType: string, revision: number): Promise<ActiveRelease> {
            const criteria = new Shopwell.Data.Criteria(1, 1);
            criteria.addFilter(Shopwell.Data.Criteria.equals('businessType', businessType));
            criteria.addFilter(Shopwell.Data.Criteria.equals('revision', revision));
            criteria.addFields('id', 'releaseId', 'businessVersion');
            const bindings = await this.repositoryFactory.create('approval_flow_binding').search(criteria);
            const binding = bindings.first();
            if (!binding) {
                throw new Error('Active approval binding could not be loaded.');
            }

            let release = this.release;
            if (binding.releaseId !== release.id) {
                const fields = new Shopwell.Data.Criteria(1, 1);
                fields.addFields('id', 'draftRevision', 'graphJson');
                const active = await this.repositoryFactory
                    .create('approval_flow_release')
                    .get(binding.releaseId, Shopwell.Context.api, fields);
                if (!active) {
                    throw new Error('Active approval release could not be loaded.');
                }
                release = active;
            }

            return {
                releaseId: release.id,
                revision: release.draftRevision,
                graph: JSON.parse(release.graphJson) as ApprovalDesignGraph,
                businessVersion: binding.businessVersion,
            };
        },
        async activate(): Promise<void> {
            if (!this.business) {
                return;
            }
            this.isActivating = true;
            this.activationError = '';
            try {
                await this.approvalFlowDesignApiService.activateRelease(this.release.id, {
                    businessType: this.business.type,
                    businessVersion: this.business.version,
                    expectedRevision: this.head?.latestRevision ?? 0,
                    expectedVersion: this.head?.version ?? 0,
                });
                this.$emit('activated', this.release.id);
            } catch (error) {
                const response = (error as HttpError<{ errors?: { code?: string; detail?: string }[] }>).response;
                const failure = response?.data.errors?.[0];
                this.conflict =
                    failure?.code === 'APPROVAL_FLOW__BINDING_REVISION_CONFLICT' ||
                    failure?.code === 'APPROVAL_FLOW__BINDING_VERSION_CONFLICT';
                this.activationError = this.conflict
                    ? this.$t('sw-approval-flow.design.activationConflict')
                    : (failure?.detail ?? this.$t('sw-approval-flow.design.activationError'));
            } finally {
                this.isActivating = false;
            }
        },
        close(): void {
            if (!this.isActivating) {
                this.$emit('close');
            }
        },
    },
});
