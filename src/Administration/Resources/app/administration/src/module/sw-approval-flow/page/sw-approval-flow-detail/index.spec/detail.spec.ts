/** @sw-package framework */
import { flushPromises } from '@vue/test-utils';
import FormControlRegistry from 'src/app/service/form-control-registry';
import type { ApprovalDetail } from '../../../approval-flow.types';
import { createWrapper, detail } from './create-wrapper';

describe('approval detail', () => {
    it('renders only the returned form, participant names and committed opinions as text', async () => {
        const { wrapper } = await createWrapper();

        expect(wrapper.text()).toContain('Transfer approval');
        expect(wrapper.text()).toContain('Alice');
        expect(wrapper.text()).toContain('Amount (minor units)');
        expect(wrapper.text()).toContain('Reviewed the amount.');
        expect(wrapper.text()).toContain('Li');
        expect(wrapper.text()).toContain('<img src=x onerror=alert(1)>');
        expect(wrapper.find('img').exists()).toBe(false);
        expect(wrapper.text()).not.toContain('payment:transfer');
        expect(wrapper.find('a').attributes('data-route')).toBe('sw.approval.flow.done');
    });

    it('shows my task deadline beside its actions and each reviewer’s own deadline on the node', async () => {
        const myDeadline = '2026-12-01T08:00:00Z';
        const previousDeadline = '2026-11-30T08:00:00Z';
        const tasks = [
            { ...detail.tasks[0], status: 'pending', dueAt: myDeadline },
            { ...detail.tasks[0], id: 'previous', assigneeId: 'author', dueAt: previousDeadline },
        ];
        const { wrapper } = await createWrapper(jest.fn().mockResolvedValue({ ...detail, tasks }));
        expect(wrapper.get('.sw-approval-flow-detail__task-actions time').attributes('datetime')).toBe(myDeadline);
        await wrapper.get('.canvas').trigger('click');
        expect(wrapper.findAll('.sw-approval-flow-progress__visits time').map((time) => time.attributes())).toEqual([
            { datetime: myDeadline, 'data-active': 'true' },
            { datetime: previousDeadline, 'data-active': 'false' },
        ]);
    });

    it('lets only the initiator remind approvers while a task is pending', async () => {
        const running = { ...detail, tasks: [{ ...detail.tasks[0], status: 'pending' }] };
        const load = jest.fn().mockResolvedValueOnce(running).mockResolvedValue(detail);
        const { wrapper, remind } = await createWrapper(load);
        expect(wrapper.find('[data-testid="remind-approvers"]').exists()).toBe(false);
        Shopwell.Store.get('session').currentUser = { id: 'author' } as Entity<'user'>;
        await flushPromises();
        remind.mockResolvedValueOnce({ status: 'noPending', nextReminderAt: null });
        await wrapper.get('[data-testid="remind-approvers"]').trigger('click');
        await flushPromises();
        expect(remind).toHaveBeenCalledWith('request-one');
        expect(load).toHaveBeenCalledTimes(2);
        expect(wrapper.find('[data-testid="remind-approvers"]').exists()).toBe(false);
    });

    it('restores the reminder deadline on open and enables the button when it expires', async () => {
        jest.useFakeTimers({ doNotFake: ['setImmediate'] });
        try {
            const running = {
                ...detail,
                request: { ...detail.request, initiatorId: 'reviewer' },
                tasks: [{ ...detail.tasks[0], status: 'pending' }],
                nextReminderAt: new Date(Date.now() + 1000).toISOString(),
            };
            const { wrapper, remind } = await createWrapper(jest.fn().mockResolvedValue(running));
            const button = wrapper.get('[data-testid="remind-approvers"]');
            expect(button.attributes('disabled')).toBeDefined();
            expect(button.text()).toContain('sw-approval-flow.reminder.availableAt');
            await jest.advanceTimersByTimeAsync(1000);
            expect(button.attributes('disabled')).toBeUndefined();

            const nextReminderAt = new Date(Date.now() + 2000).toISOString();
            remind.mockResolvedValueOnce({ status: 'recent', nextReminderAt });
            await button.trigger('click');
            await flushPromises();
            expect(button.attributes('disabled')).toBeDefined();
            await jest.advanceTimersByTimeAsync(2000);
            expect(button.attributes('disabled')).toBeUndefined();
            wrapper.unmount();
        } finally {
            jest.useRealTimers();
        }
    });

    it('reloads the request after withdrawal and shows the reason after earlier opinions', async () => {
        const load = jest
            .fn()
            .mockResolvedValueOnce({
                ...detail,
                withdrawalAction: { path: 'example/withdraw', confirmationSnippet: 'example.confirm' },
            })
            .mockResolvedValue({
                ...detail,
                request: { ...detail.request, status: 'withdrawn' },
                withdrawal: { reason: 'Wrong account', withdrawnAt: detail.request.createdAt, aggregateVersion: 4 },
            });
        const { wrapper } = await createWrapper(load);
        await wrapper.get('[data-testid="withdraw-request"]').trigger('click');
        await wrapper.get('.confirm-withdrawal').trigger('click');
        await flushPromises();
        expect(wrapper.find('[data-testid="withdraw-request"]').exists()).toBe(false);
        const entries = wrapper.findAll('.sw-approval-flow-detail__decisions li');
        expect(entries[0].text()).toContain('Reviewed the amount.');
        expect(entries[1].text()).toContain('Alice');
        expect(entries[1].text()).toContain('Wrong account');
        expect(entries[1].find('button').exists()).toBe(false);
    });

    it('opens the transfer dialog for the selected parallel task', async () => {
        const pending = { ...detail.tasks[0], status: 'pending' };
        const { wrapper } = await createWrapper(
            jest.fn().mockResolvedValue({ ...detail, tasks: [pending, { ...pending, id: 'parallel-task' }] }),
        );
        const rows = wrapper.findAll('.sw-approval-flow-detail__task-actions');
        await rows[1].get('[data-testid="decision-transfer"]').trigger('click');
        expect(wrapper.get('.decision-dialog').text()).toContain('parallel-task:transfer');
    });

    it('opens the notified task and does not substitute a different pending task for a stale link', async () => {
        const pending = { ...detail.tasks[0], status: 'pending' };
        const load = jest.fn().mockResolvedValue({
            ...detail,
            tasks: [pending, { ...pending, id: 'parallel-task' }],
        });
        const { wrapper } = await createWrapper(load);

        expect(wrapper.findAll('[data-testid="decision-approve"]')).toHaveLength(2);
        await wrapper.setProps({ taskId: 'parallel-task' });
        await flushPromises();
        expect(wrapper.findAll('[data-testid="decision-approve"]')).toHaveLength(1);
        await wrapper.get('[data-testid="decision-approve"]').trigger('click');
        expect(wrapper.get('.decision-dialog').text()).toContain('parallel-task:approved');

        await wrapper.setProps({ taskId: 'transferred-task' });
        await flushPromises();
        expect(wrapper.find('.decision-dialog').exists()).toBe(false);
        expect(wrapper.find('[data-testid="decision-approve"]').exists()).toBe(false);
        expect(wrapper.text()).toContain('sw-approval-flow.notification.taskUnavailable');
        expect(wrapper.text()).toContain('Transfer approval');
    });

    it('orders visible fields by their frozen section and groups nested values with their parent field', async () => {
        const load = jest.fn().mockResolvedValue({
            ...detail,
            form: { manager: { name: 'Alice', delegates: ['Bob'], metadata: {}, missing: null }, amount: 100 },
            formSections: [
                { id: 'payment', title: 'Payment', fields: ['amount'] },
                { id: 'staff', title: 'Staff', fields: ['manager'] },
            ],
        });
        const { wrapper } = await createWrapper(load);
        const sections = wrapper.findAll('.sw-approval-flow-detail__section');
        expect(sections.map((section) => section.get('h3').text())).toEqual(['Payment', 'Staff']);
        expect(sections[0].text()).toContain('100');
        expect(sections[1].findAll('dt').map((label) => label.text())).toEqual([
            'form.manager.name',
            'form.manager.delegates',
            'form.manager.metadata',
            'form.manager.missing',
        ]);
        expect(sections[1].findAll('dd').map((field) => field.text())).toEqual([
            'Alice',
            JSON.stringify(['Bob'], null, 2),
            '{}',
            'sw-approval-flow.detail.notFilled',
        ]);
    });

    it('displays frozen choice labels in submission order', async () => {
        const load = jest.fn().mockResolvedValue({
            ...detail,
            form: { travel: ['train-id', 'air-id'] },
            formLabels: { 'form.travel': { title: 'Transport', labelSnippet: null, selectedLabels: ['Train', 'Flight'] } },
        });
        const { wrapper } = await createWrapper(load);
        expect(wrapper.text()).toMatch(/Train.*Flight/);
        expect(wrapper.text()).not.toContain('train-id');
    });

    it('uses the registered reader for a plugin field and preserves visible data when the plugin is absent', async () => {
        const controls = new FormControlRegistry();
        const key = 'org:department@1.0.0';
        controls.registerReader(key, 'example-department');
        expect(() => controls.registerReader(key, 'another-reader')).toThrow();
        const load = jest.fn().mockResolvedValue({
            ...detail,
            form: { department: { label: 'Regional office' } },
            formLabels: { 'form.department': { title: 'Department', labelSnippet: null, control: key } },
        });
        const { wrapper } = await createWrapper(load, false, controls);
        expect(wrapper.get('.department').text()).toBe('Regional office');

        const fallback = await createWrapper(load);
        expect(fallback.wrapper.find('.department').exists()).toBe(false);
        expect(fallback.wrapper.text()).toContain('Regional office');
    });

    it('clears the previous request when another detail fails and offers a retry', async () => {
        const load = jest
            .fn()
            .mockResolvedValueOnce(detail)
            .mockRejectedValueOnce({ response: { status: 404 } })
            .mockResolvedValueOnce({ ...detail, request: { ...detail.request, title: 'Reloaded request' } });
        const { wrapper } = await createWrapper(load);
        await wrapper.setProps({ requestId: 'another-request' });
        await flushPromises();

        expect(wrapper.text()).not.toContain('Transfer approval');
        expect(wrapper.text()).toContain('sw-approval-flow.detail.notFound');
        await wrapper.find('[role="alert"] button').trigger('click');
        await flushPromises();
        expect(wrapper.text()).toContain('Reloaded request');
    });

    it('keeps empty or hidden forms empty instead of fetching unfiltered business data', async () => {
        const { wrapper, load } = await createWrapper(
            jest.fn().mockResolvedValue({ ...detail, form: {}, formLabels: {}, decisions: [] }),
        );

        expect(wrapper.text()).toContain('sw-approval-flow.detail.noVisibleFields');
        expect(wrapper.text()).toContain('sw-approval-flow.detail.noDecisions');
        expect(load).toHaveBeenCalledTimes(1);
        expect(wrapper.text()).not.toContain('Amount (minor units)');
    });

    it('ignores an old detail response after the user opens another request', async () => {
        let resolveFirst!: (value: ApprovalDetail) => void;
        const first = new Promise<ApprovalDetail>((resolve) => {
            resolveFirst = resolve;
        });
        const load = jest
            .fn()
            .mockReturnValueOnce(first)
            .mockResolvedValueOnce({ ...detail, request: { ...detail.request, title: 'New request' } });
        const { wrapper } = await createWrapper(load);
        await wrapper.setProps({ requestId: 'new-request' });
        await flushPromises();
        resolveFirst(detail);
        await flushPromises();

        expect(wrapper.text()).toContain('New request');
        expect(wrapper.text()).not.toContain('Transfer approval');
    });
    it('opens a confirmation only for the current user pending task with decision privilege', async () => {
        const pending: ApprovalDetail = { ...detail, tasks: [{ ...detail.tasks[0], status: 'pending' }] };
        const { wrapper } = await createWrapper(jest.fn().mockResolvedValue(pending));
        await wrapper.find('[data-testid="decision-approve"]').trigger('click');
        expect(wrapper.find('.decision-dialog').text()).toContain('task:approved');
    });

    it('refreshes pending tasks after a return and displays it alongside the past opinion', async () => {
        const pending: ApprovalDetail = {
            ...detail,
            diagrams: detail.diagrams.map((diagram) => ({
                ...diagram,
                nodes: diagram.nodes.map((node) => ({ ...node, name: 'Finance review' })),
            })),
            tasks: [
                ...detail.tasks,
                {
                    ...detail.tasks[0],
                    id: 'later' as EntityKey<'approval_flow_task'>,
                    status: 'pending',
                },
            ],
        };
        const returned: ApprovalDetail = {
            ...detail,
            tasks: [{ ...pending.tasks[0] }, { ...pending.tasks[1], status: 'cancelled' }],
            returns: [
                {
                    taskId: pending.tasks[1].id,
                    targetExecutionId: pending.tasks[1].executionId,
                    reason: 'Check the payee.',
                    returnedAt: null,
                    aggregateVersion: 4,
                },
            ],
        };
        const { wrapper, load } = await createWrapper(
            jest.fn().mockResolvedValueOnce(pending).mockResolvedValueOnce(returned),
        );
        await wrapper.find('[data-testid="decision-return"]').trigger('click');
        expect(wrapper.find('.decision-dialog').text()).toContain('later:return');
        expect(wrapper.getComponent({ name: 'sw-approval-flow-decision-modal' }).props('steps')).toMatchObject([
            { id: 'execution', diagramId: 'instance', nodeId: 'review', label: 'Finance review' },
        ]);
        await wrapper.find('.commit-decision').trigger('click');
        await flushPromises();

        expect(load).toHaveBeenCalledTimes(2);
        expect(wrapper.find('[data-testid="decision-return"]').exists()).toBe(false);
        expect(wrapper.findAll('.sw-approval-flow-detail__decisions li').map((row) => row.find('p').text())).toEqual([
            'Reviewed the amount.',
            'Check the payee.',
        ]);
    });

    /** @characterization */
    it('locates both ends of a return in the recorded subflow even when the main flow has the same node IDs', async () => {
        const diagram = detail.diagrams[0];
        const review = diagram.nodes[0];
        const execution = detail.executions[0];
        const subflow = { ...execution, diagramId: 'subflow' };
        const { wrapper, focusCanvas } = await createWrapper(
            jest.fn().mockResolvedValue({
                ...detail,
                diagrams: [
                    diagram,
                    {
                        ...diagram,
                        id: 'subflow',
                        nodes: [
                            { ...review, name: 'Department approval' },
                            { ...review, id: 'finance', name: 'Finance review' },
                        ],
                    },
                ],
                executions: [
                    execution,
                    { ...subflow, id: 'department-review', sequence: 3, status: 'completed' },
                    { ...subflow, id: 'finance-review', nodeId: 'finance', sequence: 4, status: 'cancelled' },
                    { ...subflow, id: 'department-reopened', sequence: 5 },
                ],
                tasks: [...detail.tasks, { ...detail.tasks[0], id: 'returned-task', executionId: 'finance-review' }],
                returns: [
                    {
                        taskId: 'returned-task',
                        targetExecutionId: 'department-review',
                        reason: 'Verify the account',
                        aggregateVersion: 4,
                        returnedAt: detail.request.createdAt,
                    },
                ],
            }),
        );

        const [opinion, returned] = wrapper.findAll('.sw-approval-flow-detail__decisions li');
        expect(opinion.get('button').text()).toBe('Step 2');
        const [from, to] = returned.findAll('button');
        expect([from.text(), to.text()]).toEqual(['Finance review', 'Department approval']);
        await from.trigger('click');
        const canvas = wrapper.getComponent({ name: 'sw-approval-flow-canvas' });
        expect(canvas.props('document')).toMatchObject({ id: 'subflow' });
        expect(focusCanvas).toHaveBeenLastCalledWith('node', 'finance');
        await to.trigger('click');
        expect(canvas.props('selectedId')).toBe('review');
        expect(focusCanvas).toHaveBeenLastCalledWith('node', 'review');
        expect(wrapper.findAll('.sw-approval-flow-progress__visits li').map((row) => row.text())).toEqual([
            expect.stringContaining('Step 3'),
        ]);
        await opinion.get('button').trigger('click');
        expect(wrapper.getComponent({ name: 'sw-approval-flow-canvas' }).props('document')).toMatchObject({
            id: diagram.id,
        });
    });

    /** @characterization */
    it.each(['transfer', 'before', 'after'])('keeps the source node on a %s assignment record', async (action) => {
        const diagram = detail.diagrams[0];
        const event = { taskId: 'task', reason: '', aggregateVersion: 4 };
        const { wrapper } = await createWrapper(
            jest.fn().mockResolvedValue({
                ...detail,
                participantNames: { author: 'Lin', reviewer: 'Lin' },
                participantUsernames: { author: 'lin.sales', reviewer: 'lin.finance' },
                diagrams: [{ ...diagram, nodes: [{ ...diagram.nodes[0], name: 'Finance review' }] }],
                tasks: [...detail.tasks, { ...detail.tasks[0], id: 'assigned', assigneeId: 'author' }],
                decisions: [],
                transfers: action === 'transfer' ? [{ ...event, replacementTaskId: 'assigned', transferredAt: null }] : [],
                addSigns:
                    action === 'transfer' ? [] : [{ ...event, addedTaskId: 'assigned', position: action, addedAt: null }],
            }),
        );

        const row = wrapper.get('.sw-approval-flow-detail__decisions li');
        expect(row.get('strong').text()).toBe('Lin · lin.finance');
        expect(row.text()).toContain('Lin · lin.sales');
        expect(row.get('button').text()).toBe('Finance review');
        await row.get('button').trigger('click');
        expect(wrapper.getComponent({ name: 'sw-approval-flow-canvas' }).props('selectedId')).toBe('review');
        const visits = wrapper.get('.sw-approval-flow-progress__visits');
        expect(visits.text()).toContain('Lin · lin.finance');
        expect(visits.text()).toContain('Lin · lin.sales');
    });

    it('shows the approval opinion and the follow-up assignment from the same command', async () => {
        const { wrapper } = await createWrapper(
            jest.fn().mockResolvedValue({
                ...detail,
                participantNames: { ...detail.participantNames, signer: 'Lin' },
                tasks: [
                    ...detail.tasks,
                    { ...detail.tasks[0], id: 'added', assigneeId: 'signer', status: 'pending', afterTaskId: 'task' },
                ],
                addSigns: [
                    {
                        taskId: 'task',
                        addedTaskId: 'added',
                        position: 'after',
                        reason: detail.decisions[0].reason,
                        addedAt: detail.decisions[0].decidedAt,
                        aggregateVersion: detail.decisions[0].aggregateVersion,
                    },
                ],
            }),
        );

        const history = wrapper.findAll('.sw-approval-flow-detail__decisions li');
        expect(history).toHaveLength(2);
        expect(history[0].text()).toContain('Reviewed the amount.');
        expect(history[1].text()).toContain('sw-approval-flow.detail.addedPostSigner');
        expect(history[1].find('p').exists()).toBe(false);
    });

    it.each(['holder', 'signer'])('shows the right actions for a preliminary review %s', async (role) => {
        const blocked = {
            ...detail.tasks[0],
            assigneeId: role === 'holder' ? 'reviewer' : 'origin',
            status: 'blocked' as const,
        };
        const added = {
            ...detail.tasks[0],
            id: 'added',
            assigneeId: role === 'signer' ? 'reviewer' : 'assignee',
            status: 'pending' as const,
            blockedTaskId: blocked.id,
        };
        const { wrapper } = await createWrapper(jest.fn().mockResolvedValue({ ...detail, tasks: [blocked, added] }));

        expect(wrapper.find('[data-testid="decision-approve"]').exists()).toBe(role === 'signer');
        expect(wrapper.find('[data-testid="decision-transfer"]').exists()).toBe(role === 'signer');
        expect(wrapper.find('[data-testid="decision-add-sign"]').exists()).toBe(false);
        expect(wrapper.find('[data-testid="decision-return"]').exists()).toBe(false);
    });

    it.each([
        'other-user',
        'completed',
        'suspended',
        'viewer',
    ])('does not offer a decision for %s', async (scenario) => {
        const pending: ApprovalDetail = {
            ...detail,
            request: { ...detail.request },
            tasks: [{ ...detail.tasks[0], status: 'pending' }],
        };
        if (scenario === 'other-user') {
            pending.tasks[0].assigneeId = 'someone-else' as EntityKey<'user'>;
        }
        if (scenario === 'completed') {
            pending.tasks[0].status = 'approved';
        }
        if (scenario === 'suspended') {
            pending.request.status = 'suspended';
        }
        const { wrapper } = await createWrapper(jest.fn().mockResolvedValue(pending), scenario !== 'viewer');
        expect(wrapper.find('[data-testid="decision-approve"]').exists()).toBe(false);
        expect(wrapper.find('[data-testid="decision-reject"]').exists()).toBe(false);
    });

    it('keeps a committed opinion distinct from a failed detail reload', async () => {
        const pending: ApprovalDetail = { ...detail, tasks: [{ ...detail.tasks[0], status: 'pending' }] };
        const load = jest
            .fn()
            .mockResolvedValueOnce(pending)
            .mockRejectedValueOnce(new Error('reload failed'))
            .mockResolvedValueOnce(detail);
        const { wrapper } = await createWrapper(load);
        await wrapper.find('[data-testid="decision-approve"]').trigger('click');
        await wrapper.find('.commit-decision').trigger('click');
        await flushPromises();
        expect(wrapper.find('.decision-dialog').exists()).toBe(false);
        expect(wrapper.text()).toContain('sw-approval-flow.decision.saved');
        expect(wrapper.text()).toContain('sw-approval-flow.decision.reloadError');
        await wrapper.find('[role="alert"] button').trigger('click');
        await flushPromises();
        expect(wrapper.text()).toContain('Reviewed the amount.');
        expect(wrapper.find('[data-testid="decision-approve"]').exists()).toBe(false);
    });
    it('clears the previous saved notice when starting an opinion on the next assigned task', async () => {
        const pending: ApprovalDetail = { ...detail, tasks: [{ ...detail.tasks[0], status: 'pending' }] };
        const next: ApprovalDetail = {
            ...pending,
            request: { ...pending.request, aggregateVersion: 4 },
            tasks: [{ ...pending.tasks[0], id: 'next-task' as EntityKey<'approval_flow_task'> }],
        };
        const { wrapper } = await createWrapper(jest.fn().mockResolvedValueOnce(pending).mockResolvedValueOnce(next));
        await wrapper.find('[data-testid="decision-approve"]').trigger('click');
        await wrapper.find('.commit-decision').trigger('click');
        await flushPromises();
        expect(wrapper.text()).toContain('sw-approval-flow.decision.saved');
        await wrapper.find('[data-testid="decision-reject"]').trigger('click');
        expect(wrapper.text()).not.toContain('sw-approval-flow.decision.saved');
        expect(wrapper.find('.decision-dialog').text()).toContain('next-task:rejected');
    });
});
