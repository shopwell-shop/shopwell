/** @sw-package framework */
import './acl';
import './sw-approval-flow-listing.scss';
import { approvalReviewFields } from './designer/approval-review-fields';
import { assigneeSummary, reviewerRoleIds, reviewerUserIds } from './designer/approval-assignee-sources';
import { approvalInboxViews, type ApprovalInboxViews } from './approval-inbox-views';
import ApprovalDesignerService from './designer/approval-designer.service';
import { registerCopyNode, registerCopyInbox } from './designer/approval-copy.extension';
import { registerConditionNode } from './designer/approval-condition.extension';
import { registerApprovalParallelNodes } from './designer/approval-parallel.extension';
import { registerNodeOrder } from './designer/approval-node-order.extension';
import { registerNodeDuplication } from './designer/approval-duplicate-node.extension';
import { approvalNodeNameExtension } from './designer/approval-node-name.extension';
import { registerApprovalReconnect } from './designer/approval-reconnect.extension';
import ApprovalFlowApiService from './service/approval-flow.api.service';
import ApprovalFlowDesignApiService from './service/approval-flow-design.api.service';
import type { SubContainer } from 'src/global.types';

declare global {
    interface ServiceContainer extends SubContainer<'service'> {
        approvalDesignerService: ApprovalDesignerService;
        approvalInboxViews: ApprovalInboxViews;
        approvalFlowApiService: ApprovalFlowApiService;
        approvalFlowDesignApiService: ApprovalFlowDesignApiService;
    }
}

/** @private */
Shopwell.Service().register(
    'approvalFlowApiService',
    () => new ApprovalFlowApiService(Shopwell.Application.getContainer('init').httpClient, Shopwell.Service('loginService')),
);

/** @private */
Shopwell.Service().register(
    'approvalFlowDesignApiService',
    () =>
        new ApprovalFlowDesignApiService(
            Shopwell.Application.getContainer('init').httpClient,
            Shopwell.Service('loginService'),
        ),
);

/**
 * Register a settings component and initial configuration for an exact node declaration.
 *
 * @public
 */
Shopwell.Service().register('approvalDesignerService', () => {
    const designer = new ApprovalDesignerService();
    const settingsComponent = 'sw-approval-flow-node-settings';

    designer.registerAssigneeToggle({
        kind: 'core:initiator',
        version: '1.0.0',
        labelSnippet: 'sw-approval-flow.designer.includeInitiator',
        summarySnippet: 'sw-approval-flow.designer.initiator',
    });

    designer.registerNode('core:start@1.0.0', {
        icon: 'regular-play',
        shape: 'terminal',
        settingsComponent,
        initialConfiguration: () => ({}),
        view: (node, translate) => ({
            tone: 'brand',
            summary: typeof node.config.businessType === 'string' ? translate(node.config.businessType) : undefined,
        }),
    });
    designer.registerNode('core:approval@1.0.0', {
        duplicable: true,
        reorderable: true,
        reviewFields: approvalReviewFields,
        directoryIds: (node, entity) => (entity === 'user' ? reviewerUserIds(node) : reviewerRoleIds(node)),
        sharedBranchInputs: ['in'],
        icon: 'regular-check-circle',
        settingsComponent,
        initialConfiguration: () => ({
            assignees: [{ kind: 'core:users' }],
            policy: { kind: 'core:all', reject: 'veto' },
            fields: [],
            emptyAssignees: 'incident',
        }),
        view: (node, translate, _business, names) => {
            const summary = assigneeSummary(node, designer.getAssigneeToggles(), translate, names);

            return {
                title: translate('sw-approval-flow.designer.reviewers'),
                tone: summary ? 'brand' : 'attention',
                summary: summary || translate('sw-approval-flow.designer.noReviewers'),
            };
        },
    });
    designer.registerNode('core:subflow@1.0.0', {
        duplicable: true,
        reorderable: true,
        icon: 'regular-flow',
        settingsComponent: 'sw-approval-flow-subflow-settings',
        initialConfiguration: () => ({}),
        view: (node, translate) => {
            return node.config.releaseId
                ? { tone: 'brand' }
                : { tone: 'attention', summary: translate('sw-approval-flow.designer.selectSubflowRelease') };
        },
    });
    designer.registerNode('core:end@1.0.0', {
        sharedBranchInputs: ['in'],
        icon: 'regular-flag',
        shape: 'terminal',
        settingsComponent,
        initialConfiguration: () => ({ outcome: 'approved' }),
        view: (node, translate) => ({
            tone: 'neutral',
            summary:
                typeof node.config.outcome === 'string'
                    ? translate(`sw-approval-flow.designer.${node.config.outcome}`)
                    : undefined,
        }),
    });

    designer.registerExtension(approvalNodeNameExtension);
    registerNodeDuplication(designer);
    registerNodeOrder(designer);
    registerApprovalParallelNodes(designer);
    registerConditionNode(designer);
    registerCopyNode(designer);
    registerApprovalReconnect(designer);

    return designer;
});

/** @private */
Shopwell.Component.register(
    'sw-approval-flow-version-comparison',
    () => import('./component/sw-approval-flow-version-comparison'),
);
/** @private */
Shopwell.Component.register(
    'sw-approval-flow-publication-review',
    () => import('./component/sw-approval-flow-publication-review'),
);
/** @private */
Shopwell.Component.register('sw-approval-flow-designer', () => import('./page/sw-approval-flow-designer'));
/** @private */
Shopwell.Component.register('sw-approval-flow-task-deadline', () => import('./component/sw-approval-flow-task-deadline'));
/** @private */
Shopwell.Component.register('sw-approval-flow-progress', () => import('./component/sw-approval-flow-progress'));
/** @private */
Shopwell.Component.register('sw-approval-flow-canvas', () => import('./component/sw-approval-flow-canvas'));
/** @private */
Shopwell.Component.register('sw-approval-flow-node-name', () => import('./component/sw-approval-flow-node-name'));
/** @private */
Shopwell.Component.register('sw-approval-flow-node-picker', () => import('./component/sw-approval-flow-node-picker'));
/** @private */
Shopwell.Component.register('sw-approval-flow-user-picker', () => import('./component/sw-approval-flow-user-picker'));
/** @private */
Shopwell.Component.register('sw-approval-flow-field-access', () => import('./component/sw-approval-flow-field-access'));
/** @private */
Shopwell.Component.register('sw-approval-flow-copy-settings', () => import('./component/sw-approval-flow-copy-settings'));
/** @private */
Shopwell.Component.register('sw-approval-flow-node-settings', () => import('./component/sw-approval-flow-node-settings'));
/** @private */
Shopwell.Component.register(
    'sw-approval-flow-connection-settings',
    () => import('./component/sw-approval-flow-connection-settings'),
);
/** @private */
Shopwell.Component.register(
    'sw-approval-flow-destination-modal',
    () => import('./component/sw-approval-flow-destination-modal'),
);
/** @private */
Shopwell.Component.register('sw-approval-flow-column-sum', () => import('./component/sw-approval-flow-column-sum'));

/** @private */
Shopwell.Component.register(
    'sw-approval-flow-condition-settings',
    () => import('./component/sw-approval-flow-condition-settings'),
);
/** @private */
Shopwell.Component.register(
    'sw-approval-flow-subflow-settings',
    () => import('./component/sw-approval-flow-subflow-settings'),
);

/** @private */
Shopwell.Component.register(
    'sw-approval-flow-condition-branch-modal',
    () => import('./component/sw-approval-flow-condition-branch-modal'),
);

/** @private */
Shopwell.Component.register(
    'sw-approval-flow-condition-order-modal',
    () => import('./component/sw-approval-flow-condition-order-modal'),
);

/** @private */
Shopwell.Component.register(
    'sw-approval-flow-condition-remove-modal',
    () => import('./component/sw-approval-flow-condition-remove-modal'),
);

/** @private */
Shopwell.Component.register(
    'sw-approval-flow-parallel-remove-modal',
    () => import('./component/sw-approval-flow-parallel-remove-modal'),
);

/** @private */
Shopwell.Component.register('sw-approval-flow-definition-list', () => import('./page/sw-approval-flow-definition-list'));
/** @private */
Shopwell.Component.register('sw-approval-flow-definition-detail', () => import('./page/sw-approval-flow-definition-detail'));
/** @private */
Shopwell.Component.register('sw-approval-flow-release-list', () => import('./component/sw-approval-flow-release-list'));
/** @private */
Shopwell.Component.register(
    'sw-approval-flow-release-activation',
    () => import('./component/sw-approval-flow-release-activation'),
);

/** @private */
Shopwell.Component.register('sw-approval-flow-submit-modal', () => import('./component/sw-approval-flow-submit-modal'));
/** @private */
Shopwell.Component.register('sw-approval-flow-list', () => import('./page/sw-approval-flow-list'));
/** @private */
Shopwell.Component.register('sw-approval-flow-task-menu', () => import('./component/sw-approval-flow-task-menu'));

/** @private */
Shopwell.Component.register('sw-approval-flow-history-line', () => import('./component/sw-approval-flow-history-line'));

/** @private */
Shopwell.Component.register('sw-approval-flow-detail', () => import('./page/sw-approval-flow-detail'));
/** @private */
Shopwell.Component.register('sw-approval-flow-status-badge', () => import('./component/sw-approval-flow-status-badge'));

/** @private */
Shopwell.Component.register('sw-approval-flow-withdraw-modal', () => import('./component/sw-approval-flow-withdraw-modal'));
/** @private */
Shopwell.Component.register('sw-approval-flow-decision-modal', () => import('./component/sw-approval-flow-decision-modal'));

/** @public */
Shopwell.Service().register('approvalInboxViews', () => approvalInboxViews);
registerCopyInbox();

/** @private */
Shopwell.Module.register('sw-approval-flow', {
    type: 'core',
    name: 'approval-flow',
    title: 'sw-approval-flow.general.title',
    description: 'sw-approval-flow.general.description',
    color: 'var(--sw-color-module-blue-default)',
    icon: 'regular-check-circle',
    routes: {
        definitions: {
            component: 'sw-approval-flow-definition-list',
            path: 'definitions',
            meta: { privilege: 'approval_flow_definition.viewer' },
        },
        definition: {
            component: 'sw-approval-flow-definition-detail',
            path: 'definition/:id',
            props: { default: (route: { params: { id: string } }) => ({ definitionId: route.params.id }) },
            meta: { privilege: 'approval_flow_definition.viewer', parentPath: 'sw.approval.flow.definitions' },
        },
        create: {
            component: 'sw-approval-flow-designer',
            path: 'definition/create',
            meta: { privilege: 'approval_flow_definition.creator', parentPath: 'sw.approval.flow.definitions' },
        },
        designer: {
            component: 'sw-approval-flow-designer',
            path: 'definition/:id/designer',
            props: { default: (route: { params: { id: string } }) => ({ definitionId: route.params.id }) },
            meta: { privilege: 'approval_flow_definition.viewer', parentPath: 'sw.approval.flow.definitions' },
        },
        todo: {
            component: 'sw-approval-flow-list',
            path: 'todo',
            props: { default: { view: 'todo' } },
            meta: { privilege: 'approval_flow.viewer' },
        },
        done: {
            component: 'sw-approval-flow-list',
            path: 'done',
            props: { default: { view: 'done' } },
            meta: { privilege: 'approval_flow.viewer', parentPath: 'sw.approval.flow.todo' },
        },
        submit: {
            path: 'submit',
            redirect: { name: 'sw.approval.flow.started', query: { create: 'true' } },
            meta: { privilege: 'approval_flow.creator', parentPath: 'sw.approval.flow.todo' },
        },
        drafts: {
            component: 'sw-approval-flow-list',
            path: 'drafts',
            props: { default: { view: 'drafts' } },
            meta: { privilege: 'approval_flow.creator', parentPath: 'sw.approval.flow.todo' },
        },
        started: {
            component: 'sw-approval-flow-list',
            path: 'started',
            props: { default: { view: 'started' } },
            meta: { privilege: 'approval_flow.viewer', parentPath: 'sw.approval.flow.todo' },
        },
        participant: {
            component: 'sw-approval-flow-list',
            path: 'inbox/:view',
            props: { default: (route: { params: { view: string } }) => ({ view: route.params.view }) },
            meta: { privilege: 'approval_flow.viewer', parentPath: 'sw.approval.flow.todo' },
        },
        detail: {
            component: 'sw-approval-flow-detail',
            path: 'detail/:id/:taskId?',
            props: {
                default: (route: { params: { id: string; taskId?: string } }) => ({
                    requestId: route.params.id,
                    taskId: route.params.taskId,
                }),
            },
            meta: { privilege: 'approval_flow.viewer', parentPath: 'sw.approval.flow.todo' },
        },
    },
    navigation: [
        {
            id: 'sw-approval-flow-definitions',
            path: 'sw.approval.flow.definitions',
            privilege: 'approval_flow_definition.viewer',
        },
        { id: 'sw-approval-flow' },
        { id: 'sw-approval-flow-todo', path: 'sw.approval.flow.todo', privilege: 'approval_flow.viewer' },
    ],
});
