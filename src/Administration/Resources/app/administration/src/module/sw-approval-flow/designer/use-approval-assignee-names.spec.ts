/** @sw-package framework */
import { computed, defineComponent, shallowRef } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import type { ApprovalDesignGraph } from '../approval-flow-design.types';
import { roleAssigneeEditor } from './approval-role-assignee.extension';
import { registerApprovalNode } from './approval-node.extension';
import { assigneeSummary } from './approval-assignee-sources';
import ApprovalDesignerService from './approval-designer.service';
import { useApprovalAssigneeNames } from './use-approval-assignee-names';

const node: ApprovalDesignGraph['nodes'][number] = {
    id: 'review',
    type: 'core:approval',
    typeVersion: '1.0.0',
    position: { x: 0, y: 0 },
    ports: [],
    extensions: {},
    config: {
        assignees: [
            { kind: 'core:users', userIds: ['one', 'two'] },
            { kind: 'acl:roles', version: '1.0.0', options: { roleIds: ['finance'] } },
            { kind: 'core:initiator', version: '1.0.0' },
        ],
    },
};

describe('approval card reviewers', () => {
    it('distinguishes a fixed member from a named role and a dynamic supervisor rule', () => {
        const designer = new ApprovalDesignerService();
        designer.registerAssigneeEditor(roleAssigneeEditor);
        designer.registerAssigneeToggle({
            kind: 'organization:direct-supervisor',
            version: '1.0.0',
            labelSnippet: 'Supervisor',
        });
        const summary = assigneeSummary(
            {
                ...node,
                config: {
                    assignees: [
                        { kind: 'core:users', userIds: ['one'] },
                        { kind: 'acl:roles', version: '1.0.0', options: { roleIds: ['finance'] } },
                        { kind: 'organization:direct-supervisor', version: '1.0.0' },
                    ],
                },
            },
            designer,
            (key) => (key === 'sw-approval-flow.designer.reviewerRoles' ? 'Approver roles' : key),
            { users: { one: 'Chen' }, roles: { finance: 'Finance' } },
        );
        expect(summary).toBe('Chen · Approver roles · Finance · Supervisor');
    });

    it('loads configured reviewers once, keeps dynamic sources and counts unreadable reviewers', async () => {
        const graph = shallowRef<ApprovalDesignGraph>({
            id: 'sample',
            schemaVersion: '1.0.0',
            nodes: [node, { ...node, id: 'audit', type: 'example:audit', typeVersion: '2.0.0' }],
            connections: [],
            extensions: {},
            meta: { name: '', formSchemaRef: '', editingMode: 'oa' },
            layout: { algorithm: '', nodes: [] },
        });
        const designer = new ApprovalDesignerService();
        registerApprovalNode(designer);
        designer.registerAssigneeEditor(roleAssigneeEditor);
        designer.registerAssigneeToggle({ kind: 'core:initiator', version: '1.0.0', labelSnippet: 'Requester' });
        designer.registerNode('example:audit@2.0.0', {
            settingsComponent: 'example-audit-settings',
            initialConfiguration: () => ({}),
            directoryIds: (_item, entity) => (entity === 'user' ? ['auditor'] : []),
        });
        const search = jest
            .fn<Promise<{ id: string; name: string }[]>, [{ ids: string[] }, unknown]>()
            .mockResolvedValue([{ id: 'one', name: '陈晓' }]);
        const create = jest.fn().mockReturnValue({ search });
        const wrapper = mount(
            defineComponent({
                setup() {
                    const names = useApprovalAssigneeNames(graph);
                    return {
                        summary: computed(() =>
                            assigneeSummary(node, designer, (key, count) => (count ? key + ' ' + count : key), names.value),
                        ),
                    };
                },
                template: '<span>{{ summary }}</span>',
            }),
            {
                global: {
                    provide: {
                        approvalDesignerService: designer,
                        repositoryFactory: { create },
                        acl: { can: (privilege: string) => privilege === 'user:read' },
                    },
                },
            },
        );
        await flushPromises();
        expect(create.mock.calls).toEqual([['user']]);
        expect(search).toHaveBeenCalledTimes(1);
        expect(search.mock.calls[0][0].ids).toEqual(['auditor', 'one', 'two']);
        expect(wrapper.text()).toBe(
            '陈晓 · sw-approval-flow.designer.reviewerCount 1 · sw-approval-flow.designer.roleCount 1 · Requester',
        );
        graph.value = { ...graph.value, nodes: graph.value.nodes.map((item) => ({ ...item, position: { x: 150, y: 0 } })) };
        await flushPromises();
        expect(search).toHaveBeenCalledTimes(1);
        wrapper.unmount();
    });
});
