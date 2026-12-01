/** @sw-package framework */
import { flushPromises } from '@vue/test-utils';
import type { ApprovalDesignGraph, ApprovalNodeDescriptor } from '../../../approval-flow-design.types';
import { registerConditionNode } from '../../../designer/approval-condition.extension';
import ApprovalDesignerService from '../../../designer/approval-designer.service';
import { registerApprovalParallelNodes } from '../../../designer/approval-parallel.extension';
import { connectedGraph, createWrapper, definitionId, subflow } from './fixtures';

const legalReview = {
    ...subflow,
    key: 'example:legal-review@2.0.0',
    type: 'example:legal-review',
    version: '2.0.0',
    ports: { receive: 'input', release: 'output' },
} satisfies ApprovalNodeDescriptor;

const condition = {
    ...subflow,
    key: 'core:condition@1.0.0',
    type: 'core:condition',
    ports: { in: 'input', fallback: 'output' },
    outputPortsFrom: 'branches',
} satisfies ApprovalNodeDescriptor;

const parallel = {
    ...subflow,
    key: 'core:parallel-split@1.0.0',
    type: 'core:parallel-split',
    ports: { in: 'input', left: 'output', right: 'output' },
} satisfies ApprovalNodeDescriptor;

function setup() {
    const designer = new ApprovalDesignerService();
    registerConditionNode(designer);
    registerApprovalParallelNodes(designer);
    const configureCondition = jest.fn((config: ApprovalDesignGraph['nodes'][number]['config']) => {
        const routing = config.routing as { region: string };
        routing.region = 'east';
        return { ...config, queue: 'appeals' };
    });
    designer.registerNode(legalReview.key, {
        settingsComponent: 'example-legal-settings',
        initialConfiguration: () => ({ queue: 'claims', routing: { region: 'west' } }),
        branchConfiguration: { condition: configureCondition, parallel: () => ({ queue: 'intake' }) },
    });

    const document = connectedGraph();
    const review = designer.createNode(legalReview, { x: 0, y: 152 });
    review.id = 'approval';
    document.nodes[1] = review;
    document.connections[0].targetPort = 'receive';
    document.nodes.push({
        ...document.nodes[0],
        id: 'end',
        type: 'core:end',
        ports: [{ id: 'in', direction: 'input', channel: 'control', cardinality: 'many' }],
        position: { x: 0, y: 304 },
    });
    document.connections.push({
        ...document.connections[0],
        id: 'review-end',
        source: review.id,
        sourcePort: 'release',
        target: 'end',
        targetPort: 'in',
    });
    return { designer, document, review, configureCondition };
}

describe('branch insertion on a registered step', () => {
    /** @characterization */
    it.each([
        { split: condition, expected: { queue: 'appeals', routing: { region: 'east' } } },
        { split: parallel, expected: { queue: 'intake' } },
    ])('saves and reopens the custom review on both paths of $split.type', async ({ split, expected }) => {
        const { designer, document, review, configureCondition } = setup();
        const catalog = [legalReview, split];
        const { wrapper, saveDraft } = await createWrapper(true, document, catalog, undefined, { designer });
        saveDraft.mockResolvedValue({ definitionId, revision: 4, graphJson: '', diagnostics: [] });

        await wrapper.get('.insert-on-line').trigger('click');
        expect(configureCondition).not.toHaveBeenCalled();
        await wrapper.get(`[data-node-option="${split.key}"]`).trigger('click');
        await wrapper.get('button[variant="primary"]').trigger('click');
        await flushPromises();

        const saved = JSON.parse(saveDraft.mock.calls[0][2]) as ApprovalDesignGraph;
        const sibling = saved.nodes.find((node) => node.type === legalReview.type && node.id !== review.id)!;
        expect(saved.nodes.find((node) => node.id === review.id)?.config).toEqual(review.config);
        expect(sibling).toMatchObject({ typeVersion: legalReview.version, ports: review.ports });
        expect(sibling.config).toEqual(expected);
        const splitId = saved.nodes.find((node) => node.type === split.type)!.id;
        const joinId = saved.nodes.find((node) => node.type === 'core:parallel-join')?.id ?? 'end';
        for (const { id } of [review, sibling]) {
            expect(saved.connections).toContainEqual(
                expect.objectContaining({ source: splitId, target: id, targetPort: 'receive' }),
            );
            expect(saved.connections).toContainEqual(
                expect.objectContaining({ source: id, sourcePort: 'release', target: joinId }),
            );
        }
        wrapper.unmount();

        const reopened = await createWrapper(true, saved, catalog, undefined, { designer });
        expect(reopened.wrapper.getComponent({ name: 'sw-approval-flow-canvas' }).props('document')).toEqual(saved);
        reopened.wrapper.unmount();
    });

    /** @characterization */
    it.each(['1.0.0', '3.0.0'])('falls back to a plain condition when version %s has no branch configuration', (version) => {
        const { designer, document, review, configureCondition } = setup();
        designer.registerNode('example:legal-review@1.0.0', {
            settingsComponent: 'example-legal-settings',
            initialConfiguration: () => ({}),
            duplicable: true,
        });
        review.typeVersion = version;
        const session = designer.createSession(document, {});
        const insert = (split: ApprovalNodeDescriptor) => ({
            connectionId: 'line',
            nextConnectionId: 'next',
            node: designer.createNode(split, review.position),
        });
        expect(designer.getNode(parallel.key)?.picker?.when?.(document, 'line')).toBe(false);
        expect(session.execute('approval:insert-parallel', insert(parallel))).toBe(false);
        expect(session.execute('approval:insert-condition', insert(condition))).toBe(true);
        const draft = session.getState().document;
        expect(draft.nodes.filter((node) => node.type === legalReview.type)).toEqual([
            expect.objectContaining({ id: review.id, config: review.config }),
        ]);
        expect(draft.connections).toContainEqual(
            expect.objectContaining({ id: 'next', target: review.id, targetPort: 'receive' }),
        );
        expect(configureCondition).not.toHaveBeenCalled();
        session.dispose();
    });
});
