/** @sw-package framework */
import { shallowMount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createApprovalTaskActions, type ApprovalTaskActions } from '../../../approval-task-actions';
import FormControlRegistry from 'src/app/service/form-control-registry';
import type { ComponentPublicInstance } from 'vue';
import type { ApprovalDetail } from '../../../approval-flow.types';

/** @private */
export const detail: ApprovalDetail = {
    nextReminderAt: null,
    withdrawal: null,
    canResubmitForm: false,
    withdrawalAction: null,
    request: {
        id: 'request-one' as EntityKey<'approval_flow_request'>,
        title: 'Transfer approval',
        businessType: 'payment:transfer',
        businessId: 'transfer',
        submissionRound: 1,
        instanceId: 'instance' as EntityKey<'approval_flow_instance'>,
        initiatorId: 'author' as EntityKey<'user'>,
        initiatorName: 'Alice',
        createdAt: '2026-11-24T08:00:00+00:00' as EntitySchema.DateTime,
        status: 'running',
        outcome: null,
        aggregateVersion: 3,
    },
    form: { amount: 100, note: '<img src=x onerror=alert(1)>' },
    formLabels: {
        'form.amount': { title: 'Amount (minor units)', labelSnippet: null },
        'form.note': { title: 'Note', labelSnippet: null },
    },
    participantUsernames: {},
    participantNames: { author: 'Alice', reviewer: 'Li' },
    diagrams: [
        {
            id: 'instance',
            draftRevision: 2,
            meta: { name: 'Transfer', editingMode: 'oa' },
            connections: [],
            takenConnections: [],
            nodes: [
                {
                    id: 'review',
                    name: null,
                    type: 'core:approval',
                    typeVersion: '1.0.0',
                    position: { x: 0, y: 152 },
                    ports: [],
                    labelSnippet: 'sw-approval-flow.node.approval',
                    branches: [],
                },
            ],
        },
    ],
    executions: [
        {
            id: 'execution' as EntityKey<'approval_flow_execution'>,
            nodeId: 'review',
            sequence: 2,
            diagramId: 'instance',
            status: 'awaiting_approval',
            outcome: null,
        },
    ],
    tasks: [
        {
            id: 'task' as EntityKey<'approval_flow_task'>,
            executionId: 'execution' as EntityKey<'approval_flow_execution'>,
            assigneeId: 'reviewer' as EntityKey<'user'>,
            status: 'approved',
            blockedTaskId: null,
            dueAt: null,
            afterTaskId: null,
        },
    ],
    returns: [],
    transfers: [],
    addSigns: [],
    decisions: [
        {
            taskId: 'task' as EntityKey<'approval_flow_task'>,
            nodeId: 'review',
            assigneeId: 'reviewer' as EntityKey<'user'>,
            decision: 'approved',
            reason: 'Reviewed the amount.',
            decidedAt: '2026-11-24T09:00:00+00:00',
            aggregateVersion: 3,
        },
    ],
};

/** @private */
export async function createWrapper(
    load = jest.fn().mockResolvedValue(detail),
    canDecide = true,
    controls = new FormControlRegistry(),
    {
        taskActions = createApprovalTaskActions(),
        stubs = {},
    }: { taskActions?: ApprovalTaskActions; stubs?: Record<string, object> } = {},
) {
    Shopwell.Store.get('session').currentUser = { id: 'reviewer' } as Entity<'user'>;
    const focusCanvas = jest.fn();
    const remind = jest.fn().mockResolvedValue({ status: 'sent', nextReminderAt: null });
    const wrapper = shallowMount(await wrapTestComponent('sw-approval-flow-detail', { sync: true }), {
        props: { requestId: 'request-one' },
        global: {
            provide: {
                approvalTaskActions: taskActions,
                approvalDesignerService: { getNode: () => undefined },
                formControlRegistry: controls,
                approvalFlowApiService: { detail: load, remind },
                acl: { can: (privilege: string) => privilege !== 'approval_flow.editor' || canDecide },
            },
            mocks: {
                $route: { query: { view: 'done', page: '2' } },
                $te: () => false,
                $t: (key: string, params?: { number?: number; name?: string }) => {
                    if (key === 'sw-approval-flow.detail.step' && params) {
                        return `Step ${params.number}`;
                    }
                    return params?.name ? `${key} ${params.name}` : key;
                },
            },
            stubs: {
                'sw-page': {
                    template:
                        '<div><slot name="smart-bar-back"/><slot name="smart-bar-header"/><slot name="smart-bar-actions"/><slot name="content"/></div>',
                },
                'sw-card-view': { template: '<div><slot/></div>' },
                'mt-card': { props: ['title'], template: '<section><h3>{{ title }}</h3><slot/></section>' },
                'i18n-t': {
                    template: '<span><slot name="actor"/><slot name="node"/><slot name="action"/><slot name="step"/></span>',
                },
                'mt-link': { template: '<button><slot/></button>' },
                'router-link': { props: ['to'], template: '<a :data-route="to.name"><slot/></a>' },
                'sw-approval-flow-task-menu': await wrapTestComponent('sw-approval-flow-task-menu', { sync: true }),
                'sw-approval-flow-history-line': await wrapTestComponent('sw-approval-flow-history-line', { sync: true }),
                'sw-approval-flow-progress': await wrapTestComponent('sw-approval-flow-progress', { sync: true }),
                'sw-approval-flow-canvas': {
                    name: 'sw-approval-flow-canvas',
                    inheritAttrs: false,
                    props: [
                        'document',
                        'selectedId',
                        'views',
                        'progress',
                        'readOnly',
                        'takenConnections',
                        'takenOutputs',
                    ],
                    methods: { focus: focusCanvas },
                    template: `<button class="canvas" @click="$emit('select-node', 'review')">{{ views.review?.summary }}</button>`,
                },
                'mt-dropdown-menu-root': { template: '<div><slot/></div>' },
                'mt-dropdown-menu-trigger': { template: '<span><slot/></span>' },
                'mt-dropdown-menu-portal': { template: '<div><slot/></div>' },
                'mt-action-menu': { template: '<div><slot/></div>' },
                'mt-action-menu-item': { template: `<button role="menuitem" @click="$emit('select')"><slot/></button>` },
                'mt-tabs': true,
                'mt-icon': true,
                'mt-button': { template: '<button><slot/></button>' },
                'mt-banner': { template: '<section role="alert"><slot/></section>' },
                'sw-loader': true,
                'example-department': { props: ['value'], template: '<span class="department">{{ value.label }}</span>' },
                'sw-approval-flow-task-deadline': {
                    props: ['dueAt', 'active'],
                    template: '<time :datetime="dueAt" :data-active="active"/>',
                },
                'sw-approval-flow-status-badge': true,
                'sw-approval-flow-withdraw-modal': {
                    template: `<button class="confirm-withdrawal" @click="$emit('refresh')">Confirm</button>`,
                },
                'sw-approval-flow-decision-modal': {
                    name: 'sw-approval-flow-decision-modal',
                    props: [
                        'taskId',
                        'action',
                        'steps',
                        'nodeLabel',
                    ],
                    template: `<div class="decision-dialog"><span>{{ taskId }}:{{ action }}</span><button class="commit-decision" @click="$emit('completed')">Confirm</button></div>`,
                },
                ...stubs,
            },
        },
    });
    await flushPromises();
    return {
        focusCanvas,
        wrapper: wrapper as unknown as VueWrapper<ComponentPublicInstance<{ requestId: string; taskId?: string }>>,
        load,
        remind,
    };
}
