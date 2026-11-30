/** @sw-package framework */
import { effectScope } from 'vue';
import ApprovalDesignerService from './approval-designer.service';
import { approvalNodeNameExtension, SET_NODE_NAME } from './approval-node-name.extension';
import { APPROVAL_NODE_STEP } from './approval-editing.extension';
import { canConnect, useApprovalEditorSession } from './approval-editor-session';
import type { ApprovalDesignGraph, ApprovalNodeDescriptor } from '../approval-flow-design.types';

function document(): ApprovalDesignGraph {
    return {
        id: 'flow',
        schemaVersion: '1.0.0',
        meta: { name: 'Approval', editingMode: 'free', formSchemaRef: 'payment:transfer' },
        nodes: ['first', 'second'].map((id) => ({
            id,
            type: 'core:approval',
            typeVersion: '1.0.0',
            config: { pluginValue: { keep: true } },
            position: { x: 0, y: 0 },
            ports: [
                { id: 'in', direction: 'input', channel: 'control', cardinality: 'one' },
                { id: 'out', direction: 'output', channel: 'control', cardinality: 'one' },
            ],
            extensions: {},
        })),
        connections: [],
        layout: { algorithm: 'core:layered', nodes: [] },
        extensions: {},
    };
}

describe('approval editor session', () => {
    it('removes the naming panel and command together and preserves the named node', () => {
        const graph = document();
        graph.nodes[0].type = 'purchase:budget';
        const designer = new ApprovalDesignerService();
        designer.registerExtension(approvalNodeNameExtension);
        const session = designer.createSession(graph, {});
        const target = { nodeId: 'first' };

        expect(session.components('panel', target)).toHaveLength(1);
        expect(session.execute(SET_NODE_NAME, { id: 'first', name: 'Budget review' })).toBe(true);
        session.uninstall(approvalNodeNameExtension.name);

        expect(session.components('panel', target)).toEqual([]);
        expect(session.context.commands.canExecute(SET_NODE_NAME)).toBe(false);
        expect(session.getState().document.nodes[0].name).toBe('Budget review');
        session.dispose();
    });

    it('keeps destinations through branch renames and reordering, and undoes branch removal with its link', () => {
        const designer = new ApprovalDesignerService();
        const descriptor: ApprovalNodeDescriptor = {
            key: 'purchase:budget@1.0.0',
            type: 'purchase:budget',
            version: '1.0.0',
            labelSnippet: 'purchase.budget',
            configurationSchema: '{}',
            draftConfigurationSchema: '{}',
            configurationSchemaId: 'purchase:budget',
            configurationSchemaHash: '',
            ports: { in: 'input', fallback: 'output' },
            outputPortsFrom: 'rules',
            allowedEffects: ['advance'],
        };
        designer.registerNode(descriptor.key, {
            settingsComponent: 'purchase-budget-settings',
            initialConfiguration: () => ({ rules: [{ id: 'office' }, { id: 'equipment' }] }),
        });
        const graph = document();
        const route = designer.createNode(descriptor, { x: 0, y: 0 });
        graph.nodes.push(route);
        graph.connections = ['office', 'equipment'].map((id, i) => ({
            id,
            source: route.id,
            sourcePort: id,
            target: graph.nodes[i].id,
            targetPort: 'in',
            condition: { kind: 'always' },
            extensions: {},
        }));
        const session = designer.createSession(graph, {}, [descriptor]);
        const setRules = (rules: { id: string; label: string }[]) =>
            session.execute('approval:set-configuration', { id: route.id, config: { rules } });
        const equipment = { id: 'equipment', label: 'Capital expenditure' };
        const office = { id: 'office', label: 'Office supplies' };

        expect(route.ports.map((port) => port.id)).toEqual([
            'in',
            'fallback',
            'office',
            'equipment',
        ]);
        expect(setRules([equipment, office])).toBe(true);
        const reordered = session.getState().document;
        expect(reordered.nodes.at(-1)?.ports.map((port) => port.id)).toEqual([
            'in',
            'fallback',
            'equipment',
            'office',
        ]);
        expect(reordered.connections).toEqual(graph.connections);
        expect(setRules([office])).toBe(true);
        expect(session.getState().document.connections).toEqual([graph.connections[0]]);
        session.undo();
        expect(session.getState().document).toEqual(reordered);
        session.dispose();
    });

    it('undoes a move without losing the node configuration', () => {
        const scope = effectScope();
        const designer = new ApprovalDesignerService();
        const session = scope.run(useApprovalEditorSession);
        if (!session) {
            throw new Error('Could not open the editor session');
        }
        session.load(designer.createSession(document(), {}), true);

        session.execute('approval:move-node', { id: 'first', position: { x: 164, y: 0 } });
        expect(session.isDirty.value).toBe(true);
        session.editorSession.value?.undo();
        expect(session.isDirty.value).toBe(false);
        session.editorSession.value?.redo();
        expect(session.graph.value?.nodes[0]).toMatchObject({
            position: { x: 164, y: 0 },
            config: { pluginValue: { keep: true } },
        });

        scope.stop();
    });

    it('installs plugin tools and events independently in each editor session', () => {
        const designer = new ApprovalDesignerService();
        const destroy = jest.fn();
        const changed = jest.fn();
        designer.registerExtension({
            name: 'expense:designer',
            setup({ commands, ui, events }) {
                commands.register({
                    name: 'expense:rename',
                    execute(graph) {
                        graph.meta.name = 'Expense review';

                        return graph;
                    },
                });
                ui.registerAction({
                    name: 'expense:rename',
                    position: 'toolbar',
                    labelKey: 'expense.rename',
                    command: 'expense:rename',
                });
                events.subscribe('document.changed', changed);
                return destroy;
            },
        });

        const editor = designer.createSession(document(), {});
        const viewer = designer.createSession(document(), { canEdit: () => false });

        expect(editor.actions('toolbar').map((action) => action.name)).toEqual(['expense:rename']);
        expect(viewer.runAction('expense:rename')).toBe(false);
        expect(editor.runAction('expense:rename')).toBe(true);
        expect(editor.getState().document.meta.name).toBe('Expense review');
        expect(viewer.getState().document.meta.name).toBe('Approval');
        expect(changed).toHaveBeenCalledTimes(1);

        editor.undo();
        expect(editor.getState().document.meta.name).toBe('Approval');
        editor.dispose();
        viewer.dispose();
        expect(destroy).toHaveBeenCalledTimes(2);
    });

    it('inserts and removes a serial node without discarding the incoming connection configuration', () => {
        const graph = document();
        graph.meta.editingMode = 'oa';
        graph.nodes[1].position.y = APPROVAL_NODE_STEP;
        const connection = {
            id: 'original',
            source: 'first',
            sourcePort: 'out',
            target: 'second',
            targetPort: 'in',
            condition: { kind: 'expression', expression: 'amount > 100' },
            extensions: { 'expense:rule': true },
        };
        graph.connections.push(connection);

        const editor = new ApprovalDesignerService().createSession(graph, {});
        editor.execute('approval:insert-node', {
            connectionId: 'original',
            node: { ...graph.nodes[0], id: 'review' },
            nextConnectionId: 'next',
        });

        const inserted = editor.getState().document;
        expect(inserted.connections).toEqual([
            { ...connection, target: 'review' },
            {
                id: 'next',
                source: 'review',
                sourcePort: 'out',
                target: 'second',
                targetPort: 'in',
                condition: { kind: 'always' },
                extensions: {},
            },
        ]);
        expect(inserted.nodes.map((node) => [node.id, node.position.y])).toEqual([
            ['first', 0],
            ['second', APPROVAL_NODE_STEP * 2],
            ['review', APPROVAL_NODE_STEP],
        ]);
        editor.undo();
        expect(editor.getState().document).toEqual(graph);

        editor.redo();
        editor.execute('approval:remove-node', 'review');
        expect(editor.getState().document.connections).toEqual([connection]);
        editor.dispose();
    });

    it('rejects saturated ports and cycles while leaving valid connections available', () => {
        const graph = document();
        const forward = { source: 'first', sourcePort: 'out', target: 'second', targetPort: 'in' };
        const backward = { source: 'second', sourcePort: 'out', target: 'first', targetPort: 'in' };
        expect(canConnect(graph, forward)).toBe(true);

        graph.connections.push({ ...forward, id: 'edge', condition: { kind: 'always' }, extensions: {} });

        expect(canConnect(graph, forward)).toBe(false);
        expect(canConnect(graph, backward)).toBe(false);
    });
});
