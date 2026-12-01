/** @sw-package framework */
import type { ApprovalDesignGraph, ApprovalNodeDescriptor } from '../approval-flow-design.types';
import { ADD_CONDITION_BRANCH, APPLY_CONDITION_BRANCH, conditionBranchRoutes } from './approval-condition-branch';
import { ORDER_CONDITION_BRANCHES } from './approval-condition-branch-order';
import { branchRemovalScope, REMOVE_CONDITION_BRANCH } from './approval-condition-branch-removal';
import { registerConditionNode, type ConditionBranch } from './approval-condition.extension';
import { createApprovalDesignGraph } from './approval-design-graph';
import ApprovalDesignerService from './approval-designer.service';
import { registerApprovalNode } from './approval-node.extension';
import { registerApprovalParallelNodes } from './approval-parallel.extension';

function descriptor(type: string, ports: ApprovalNodeDescriptor['ports']): ApprovalNodeDescriptor {
    return {
        key: type + '@1.0.0',
        type,
        version: '1.0.0',
        labelSnippet: type,
        ports,
        allowedEffects: type === 'core:end' ? ['complete'] : ['advance'],
        configurationSchema: '{}',
        draftConfigurationSchema: '{}',
        configurationSchemaHash: '',
        configurationSchemaId: type,
    };
}

function setup() {
    const designer = new ApprovalDesignerService();
    registerApprovalNode(designer);
    designer.registerNode('core:end@1.0.0', {
        settingsComponent: '',
        initialConfiguration: () => ({}),
        sharedBranchInputs: ['in'],
    });
    registerConditionNode(designer);
    registerApprovalParallelNodes(designer);
    const approval = descriptor('core:approval', { in: 'input', out: 'output' });
    const condition = { ...descriptor('core:condition', { in: 'input', fallback: 'output' }), outputPortsFrom: 'branches' };
    const catalog = {
        graphSchema: '{}',
        approvalPolicies: [],
        timeoutPolicies: [],
        businessTypes: [],
        nodeTypes: [
            descriptor('core:start', { out: 'output' }),
            approval,
            descriptor('core:end', { in: 'input' }),
            condition,
        ],
    };
    const graph = createApprovalDesignGraph(catalog, designer);
    const [start, review, end] = graph.nodes;
    const session = designer.createSession(graph, {}, catalog.nodeTypes);
    const gate = designer.createNode(condition, { x: 0, y: 0 });
    session.execute('approval:insert-condition', {
        connectionId: graph.connections[0].id,
        node: gate,
        nextConnectionId: 'default',
    });
    const routes = (draft: ApprovalDesignGraph, conditionId: string) =>
        conditionBranchRoutes(draft, { conditionId, branchId: 'new' }, catalog.nodeTypes, designer);
    return { designer, session, gate, approval, condition, start, review, end, routes, catalog };
}

describe('adding a route to a conditional approval', () => {
    it('inserts and connects a separate reviewer in a single undoable edit', () => {
        const { session, gate, approval, end, routes } = setup();
        const before = session.getState().document;
        expect(session.runAction(ADD_CONDITION_BRANCH, { nodeId: gate.id })).toBe(true);
        const props = session.activeDialog!.props;
        session.context.ui.closeDialog();
        expect(session.getState().document).toEqual(before);
        const destination = routes(before, gate.id).continuation;
        expect(destination).toEqual({ target: end.id, targetPort: 'in' });
        const edit = { ...props, label: 'Foreign currency', destination, stepType: approval.key };
        expect(session.execute(APPLY_CONDITION_BRANCH, edit)).toBe(true);
        const changed = session.getState().document;
        const review = changed.nodes.find((node) => !before.nodes.some(({ id }) => id === node.id))!;
        expect(changed.connections).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ source: gate.id, sourcePort: props.branchId, target: review.id }),
                expect.objectContaining({ source: review.id, target: end.id }),
            ]),
        );
        const positions = changed.nodes.filter(({ type }) => type === 'core:approval').map(({ position }) => position);
        expect(new Set(positions.map(({ x }) => x)).size).toBe(3);
        expect(new Set(positions.map(({ y }) => y)).size).toBe(1);
        expect(session.execute(APPLY_CONDITION_BRANCH, edit)).toBe(false);
        session.undo();
        expect(session.getState().document).toEqual(before);
        session.redo();
        expect(session.getState().document).toEqual(changed);
    });

    it('changes only matching priority and restores the complete draft in one undo', () => {
        const { session, gate, review } = setup();
        const first = gate.ports.find(({ id, direction }) => direction === 'output' && id !== 'fallback')!.id;
        session.execute(APPLY_CONDITION_BRANCH, {
            conditionId: gate.id,
            branchId: 'express',
            label: 'Express',
            destination: { target: review.id, targetPort: 'in' },
        });
        const before = session.getState().document;
        const reorder = (branchIds: string[]) =>
            session.execute(ORDER_CONDITION_BRANCHES, { conditionId: gate.id, branchIds });
        expect(reorder([first, 'express'])).toBe(false);
        expect(reorder(['express', 'express'])).toBe(false);
        expect(reorder(['fallback', first])).toBe(false);
        expect(reorder([first])).toBe(false);
        expect(reorder(['express', first])).toBe(true);

        const expected = structuredClone(before);
        const condition = expected.nodes.find(({ id }) => id === gate.id)!;
        (condition.config.branches as ConditionBranch[]).reverse();
        expect(session.getState().document).toEqual(expected);
        session.undo();
        expect(session.getState().document).toEqual(before);
        session.redo();
        expect(session.getState().document).toEqual(expected);
    });

    it('can add a second review on only the matching route before a shared end', () => {
        const { designer, session, condition, approval, review, end } = setup();
        const before = session.getState().document;
        const exit = before.connections.find((edge) => edge.source === review.id)!;
        const inner = designer.createNode(condition, review.position);
        session.execute('approval:insert-condition', { connectionId: exit.id, node: inner, nextConnectionId: 'direct' });
        const nested = session.getState().document;
        const routes = nested.connections.filter((edge) => edge.source === inner.id);
        expect(routes.map((edge) => edge.sourcePort).sort()).toEqual(
            inner.ports
                .filter((p) => p.direction === 'output')
                .map((p) => p.id)
                .sort(),
        );
        expect(routes.every((edge) => edge.target === end.id && edge.targetPort === 'in')).toBe(true);
        const matching = routes.find((edge) => edge.sourcePort !== 'fallback')!;
        const extra = designer.createNode(approval, review.position);
        session.execute('approval:insert-node', {
            connectionId: matching.id,
            node: extra,
            nextConnectionId: 'after-review',
        });
        const reopened = designer.createSession(
            JSON.parse(JSON.stringify(session.getState().document)) as ApprovalDesignGraph,
            {},
        );
        expect(reopened.getState().document.connections).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ source: inner.id, sourcePort: 'fallback', target: end.id }),
                expect.objectContaining({ id: matching.id, source: inner.id, target: extra.id }),
                expect.objectContaining({ source: extra.id, target: end.id }),
            ]),
        );
        session.undo();
        expect(session.getState().document).toEqual(nested);
        session.undo();
        expect(session.getState().document).toEqual(before);
    });

    it('links to an existing reviewer and restores its original input on undo', () => {
        const { session, gate, review, start } = setup();
        const before = session.getState().document;
        const edit = {
            conditionId: gate.id,
            branchId: 'express',
            label: 'Express',
            destination: { target: review.id, targetPort: 'in' },
        };
        expect(
            session.execute(APPLY_CONDITION_BRANCH, { ...edit, destination: { target: start.id, targetPort: 'out' } }),
        ).toBe(false);
        expect(session.execute(APPLY_CONDITION_BRANCH, edit)).toBe(true);
        const changed = session.getState().document;
        expect(changed.nodes).toHaveLength(before.nodes.length);
        expect(changed.nodes.find(({ id }) => id === review.id)?.ports[0].cardinality).toBe('many');
        expect(changed.connections.at(-1)).toMatchObject({ source: gate.id, sourcePort: edit.branchId, target: review.id });
        session.undo();
        expect(session.getState().document).toEqual(before);
    });

    it('respects occupied plugin inputs, incomplete routes and read-only sessions', () => {
        const { designer, session, gate, review, end, routes } = setup();
        const graph = session.getState().document;
        graph.nodes.find(({ id }) => id === review.id)!.type = 'plugin:review';
        graph.connections = graph.connections.filter((edge) => edge.source !== gate.id || edge.sourcePort === 'fallback');
        expect(routes(graph, gate.id).continuation).toBeUndefined();
        const targets = routes(graph, gate.id).targets.map(({ target }) => target);
        expect(targets).not.toContain(review.id);
        expect(targets).not.toContain(gate.id);
        expect(targets).toContain(end.id);
        const readOnly = designer.createSession(graph, { canEdit: () => false });
        expect(readOnly.runAction(ADD_CONDITION_BRANCH, { nodeId: gate.id })).toBe(false);
    });

    it('offers the parallel join to a condition within the lane and excludes the opposite lane and downstream end', () => {
        const { designer, session, gate, review, end, routes } = setup();
        const split = designer.createNode(
            descriptor('core:parallel-split', { in: 'input', left: 'output', right: 'output' }),
            { x: 0, y: 0 },
        );
        expect(
            session.execute('approval:insert-parallel', {
                connectionId: 'default',
                node: split,
                nextConnectionId: 'left-review',
            }),
        ).toBe(true);
        const inner = designer.createNode(
            { ...descriptor('core:condition', { in: 'input', fallback: 'output' }), outputPortsFrom: 'branches' },
            { x: 0, y: 0 },
        );
        expect(
            session.execute('approval:insert-condition', {
                connectionId: 'left-review',
                node: inner,
                nextConnectionId: 'inner-default',
            }),
        ).toBe(true);
        const graph = session.getState().document;
        const joinId = graph.nodes.find(({ id }) => id === split.id)!.config.joinNodeId;
        const other = graph.connections.find((edge) => edge.source === split.id && edge.sourcePort === 'right')!;
        const targets = routes(graph, inner.id).targets.map(({ target }) => target);
        expect(targets).toContain(review.id);
        expect(targets).toContain(joinId);
        expect(targets).not.toContain(other.target);
        expect(targets).not.toContain(end.id);
        expect(routes(graph, gate.id).targets.map(({ target }) => target)).not.toContain(joinId);
    });

    it('adds a higher-priority leave rule across a serial plugin and a nested decision in one undoable edit', () => {
        const { designer, gate, approval, condition, review, end, session, catalog } = setup();
        const plugin = descriptor('leave:check-balance', { request: 'input', checked: 'output' });
        designer.registerNode(plugin.key, { settingsComponent: 'leave-balance-settings', initialConfiguration: () => ({}) });
        const types = [...catalog.nodeTypes, plugin];
        const graph = session.getState().document;
        graph.meta.formSchemaRef = 'leave:request';
        const editor = designer.createSession(graph, {}, types);
        const inner = designer.createNode(condition, review.position);
        const exit = graph.connections.find((edge) => edge.source === review.id)!;
        editor.execute('approval:insert-condition', {
            connectionId: exit.id,
            node: inner,
            nextConnectionId: 'nested-default',
        });
        editor.execute('approval:insert-node', {
            connectionId: 'default',
            node: designer.createNode(plugin, review.position),
            nextConnectionId: 'after-balance',
        });
        const before = editor.getState().document;
        const edit = { conditionId: gate.id, branchId: 'long-leave', label: 'Long leave', beforeBranchId: gate.ports[2].id };
        const recommendation = conditionBranchRoutes(before, edit, types, designer).continuation;
        expect(recommendation).toEqual({ target: end.id, targetPort: 'in' });
        expect(
            editor.execute(APPLY_CONDITION_BRANCH, {
                ...edit,
                destination: recommendation,
                stepType: approval.key,
            }),
        ).toBe(true);
        const changed = editor.getState().document;
        const branches = changed.nodes.find((node) => node.id === gate.id)!.config.branches;
        expect(branches).toMatchObject([{ id: 'long-leave' }, { id: edit.beforeBranchId }]);
        editor.undo();
        expect(editor.getState().document).toEqual(before);
        editor.redo();
        expect(editor.getState().document).toEqual(changed);

        const waiting: ApprovalNodeDescriptor = { ...plugin, allowedEffects: ['wait', 'advance'] };
        expect(conditionBranchRoutes(before, edit, [...catalog.nodeTypes, waiting], designer).continuation).toBeUndefined();
        expect(conditionBranchRoutes(before, edit, catalog.nodeTypes, designer).continuation).toBeUndefined();
        const incomplete = { ...before, connections: before.connections.filter((edge) => edge.id !== 'nested-default') };
        expect(conditionBranchRoutes(incomplete, edit, types, designer).continuation).toBeUndefined();
    });

    it('stops at the first shared input and respects a plugin input that forbids extra connections', () => {
        const { designer, gate, review, end, session, catalog, condition } = setup();
        const type = descriptor('example:record', { record: 'input', out: 'output' });
        const types = [...catalog.nodeTypes, type];
        const graph = session.getState().document;
        const record = designer.createNode(type, review.position);
        graph.nodes.push(record);
        const exit = graph.connections.find((edge) => edge.target === end.id)!;
        const next = { ...exit, id: 'record-end', source: record.id, sourcePort: 'out' };
        graph.connections
            .filter((edge) => edge.target === end.id)
            .forEach((edge) => {
                edge.target = record.id;
                edge.targetPort = 'record';
            });
        graph.connections.push(next);
        record.ports[0].cardinality = 'many';
        const edit = { conditionId: gate.id, branchId: 'extra' };
        expect(conditionBranchRoutes(graph, edit, types, designer).continuation).toEqual({
            target: record.id,
            targetPort: 'record',
        });

        const single = designer.createNode(type, review.position);
        graph.nodes.push(single);
        next.target = single.id;
        next.targetPort = 'record';
        const editor = designer.createSession(graph, {}, types);
        const nested = designer.createNode(condition, review.position);
        editor.execute('approval:insert-condition', { connectionId: next.id, node: nested, nextConnectionId: 'to-single' });
        const after = editor.getState().document;
        expect(after.nodes.find((node) => node.id === single.id)?.ports[0].cardinality).toBe('one');
        expect(after.connections.filter((edge) => edge.target === single.id)).toHaveLength(1);

        designer.registerNode(type.key, {
            sharedBranchInputs: ['record'],
            settingsComponent: '',
            initialConfiguration: () => ({}),
        });
        const optedIn = designer.createSession(graph, {}, types);
        optedIn.execute('approval:insert-condition', { connectionId: next.id, node: nested, nextConnectionId: 'to-single' });
        expect(optedIn.getState().document.connections.filter((edge) => edge.target === single.id)).toHaveLength(2);
    });

    it('uses a plugin scope declaration to constrain both the picker and the command', () => {
        const { designer, session, gate, review, end, routes, catalog } = setup();
        const graph = session.getState().document;
        const sibling = graph.connections.find((edge) => edge.source === gate.id && edge.target !== review.id)!;
        const split = descriptor('leave:department-split', { in: 'input', first: 'output', second: 'output' });
        graph.nodes.push(designer.createNode(split, { x: 0, y: 0 }));
        designer.registerNode(split.key, {
            settingsComponent: 'leave-department-settings',
            initialConfiguration: () => ({}),
            branchScope: () => ({ joinId: end.id, lanes: [new Set([gate.id, review.id]), new Set([sibling.target])] }),
        });
        const targets = routes(graph, gate.id).targets.map((endpoint) => endpoint.target);
        expect(targets).toContain(end.id);
        expect(targets).not.toContain(sibling.target);
        const editor = designer.createSession(graph, {}, [...catalog.nodeTypes, split]);
        expect(
            editor.execute(APPLY_CONDITION_BRANCH, {
                conditionId: gate.id,
                branchId: 'cross-lane',
                label: 'Invalid',
                destination: { target: sibling.target, targetPort: 'in' },
            }),
        ).toBe(false);
    });

    it('can start a route in an unfinished draft with no downstream nodes', () => {
        const { designer, session, gate, approval, catalog } = setup();
        const graph = session.getState().document;
        graph.nodes = [graph.nodes.find(({ id }) => id === gate.id)!];
        graph.connections = [];
        const draft = designer.createSession(graph, {}, catalog.nodeTypes);
        expect(
            draft.execute(APPLY_CONDITION_BRANCH, {
                conditionId: gate.id,
                branchId: 'new',
                label: 'New',
                stepType: approval.key,
            }),
        ).toBe(true);
        const review = draft.getState().document.nodes.find((node) => node.type === approval.type)!;
        expect(draft.getState().document.connections).toEqual([
            expect.objectContaining({ source: gate.id, target: review.id }),
        ]);
    });
});

describe('removing a conditional route', () => {
    it('removes a nested route as one edit and stops where another route enters the graph', () => {
        const { designer, session, gate, review, end, approval, condition } = setup();
        const branch = { conditionId: gate.id, branchId: 'foreign' };
        session.execute(APPLY_CONDITION_BRANCH, {
            ...branch,
            label: 'Foreign',
            destination: { target: review.id, targetPort: 'in' },
            stepType: approval.key,
        });
        const { connections } = session.getState().document;
        const specialistId = connections.find(
            (edge) => edge.source === gate.id && edge.sourcePort === branch.branchId,
        )!.target;
        const exit = connections.find((edge) => edge.source === specialistId)!;
        const nested = designer.createNode(condition, review.position);
        session.execute('approval:insert-condition', { connectionId: exit.id, node: nested, nextConnectionId: 'regular' });
        const graph = session.getState().document;
        const plugin = designer.createNode(descriptor('plugin:check', { in: 'input', out: 'output' }), review.position);
        const nestedExit = graph.connections.find((edge) => edge.source === nested.id && edge.sourcePort !== 'fallback')!;
        session.execute('approval:insert-node', { connectionId: nestedExit.id, node: plugin, nextConnectionId: 'checked' });
        const before = session.getState().document;
        before.layout.nodes = before.nodes.map(({ id }) => ({ nodeId: id, width: 120, height: 80, collapsed: true }));
        const draft = designer.createSession(before, {});
        const { removed, retained } = branchRemovalScope(before, branch, designer);
        expect(removed).toEqual(new Set([specialistId, nested.id, plugin.id]));
        expect(retained).toEqual(new Set([review.id]));
        draft.context.ui.openDialog(REMOVE_CONDITION_BRANCH, branch);
        draft.context.ui.closeDialog();
        expect(draft.getState().canUndo).toBe(false);

        expect(draft.execute(REMOVE_CONDITION_BRANCH, branch)).toBe(true);
        const after = draft.getState().document;
        expect(after.nodes.map(({ id }) => id)).toEqual(before.nodes.map(({ id }) => id).filter((id) => !removed.has(id)));
        expect(after.layout.nodes).toEqual(before.layout.nodes.filter(({ nodeId }) => !removed.has(nodeId)));
        expect(after.connections).toEqual(
            before.connections.filter((edge) => !removed.has(edge.target) && !removed.has(edge.source)),
        );
        expect(after.connections).toContainEqual(expect.objectContaining({ source: review.id, target: end.id }));
        expect(after.nodes.find(({ id }) => id === gate.id)?.ports).not.toContainEqual(
            expect.objectContaining({ id: 'foreign' }),
        );
        expect(draft.execute(REMOVE_CONDITION_BRANCH, branch)).toBe(false);
        draft.undo();
        expect(draft.getState().document).toEqual(before);
        draft.redo();
        expect(draft.getState().document).toEqual(after);
    });

    it('keeps a direct shared destination, the default branch and an end in an incomplete draft', () => {
        const { designer, session, gate, review, end } = setup();
        const branch = { conditionId: gate.id, branchId: 'direct' };
        session.execute(APPLY_CONDITION_BRANCH, {
            ...branch,
            label: 'Direct',
            destination: { target: review.id, targetPort: 'in' },
        });
        const before = session.getState().document;
        expect(branchRemovalScope(before, branch, designer)).toEqual({ removed: new Set(), retained: new Set([review.id]) });
        expect(session.execute(REMOVE_CONDITION_BRANCH, { ...branch, branchId: 'fallback' })).toBe(false);
        expect(designer.createSession(before, { canEdit: () => false }).execute(REMOVE_CONDITION_BRANCH, branch)).toBe(
            false,
        );
        session.execute(REMOVE_CONDITION_BRANCH, branch);
        expect(session.getState().document.connections).toEqual(
            before.connections.filter((edge) => edge.sourcePort !== 'direct'),
        );
        const direct = before.connections.find((edge) => edge.sourcePort === 'direct')!;
        before.connections = [{ ...direct, target: end.id }];
        expect(branchRemovalScope(before, branch, designer)).toEqual({ removed: new Set(), retained: new Set([end.id]) });
        before.connections = [];
        const incomplete = designer.createSession(before, {});
        expect(incomplete.execute(REMOVE_CONDITION_BRANCH, branch)).toBe(true);
        expect(incomplete.getState().document.nodes.map(({ id }) => id)).toEqual(before.nodes.map(({ id }) => id));
    });

    it('collects a join only when its incoming routes and its registered scope owner are removed', () => {
        const { designer, session, gate, review, end, approval } = setup();
        const branch = { conditionId: gate.id, branchId: 'scoped' };
        session.execute(APPLY_CONDITION_BRANCH, {
            ...branch,
            label: 'Scoped',
            destination: { target: end.id, targetPort: 'in' },
            stepType: approval.key,
        });
        const graph = session.getState().document;
        const splitId = graph.connections.find(
            (edge) => edge.source === gate.id && edge.sourcePort === branch.branchId,
        )!.target;
        const join = designer.createNode(approval, review.position);
        const outside = designer.createNode(descriptor('plugin:scope', {}), review.position);
        const exit = graph.connections.find((edge) => edge.source === splitId)!;
        graph.connections.push(
            { ...exit, id: 'left', target: join.id },
            { ...exit, id: 'right', sourcePort: 'right', target: join.id },
        );
        exit.source = join.id;
        graph.nodes.push(join, outside);
        expect(branchRemovalScope(graph, branch, designer).removed).toEqual(new Set([splitId, join.id]));
        designer.registerNode('plugin:scope@1.0.0', {
            settingsComponent: '',
            initialConfiguration: () => ({}),
            branchScope: () => ({ joinId: join.id, lanes: [] }),
        });
        expect(branchRemovalScope(graph, branch, designer)).toEqual({
            removed: new Set([splitId]),
            retained: new Set([join.id]),
        });
    });
});
