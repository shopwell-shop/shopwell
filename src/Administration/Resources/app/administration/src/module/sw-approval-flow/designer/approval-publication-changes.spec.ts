/** @sw-package framework */
import { connectedGraph } from '../page/sw-approval-flow-designer/index.spec/fixtures';
import { publicationChanges } from './approval-publication-changes';
import type { ApprovalDesignGraph } from '../approval-flow-design.types';

function compare(before: ApprovalDesignGraph, after: ApprovalDesignGraph) {
    const views = (graph: ApprovalDesignGraph) =>
        new Map(graph.nodes.map((node) => [node.id, { title: node.name ?? node.id }]));
    return publicationChanges(
        { graph: before, views: views(before) },
        { graph: after, views: views(after) },
        (key) => key.split('.').pop() ?? key,
    );
}

describe('approval graph changes', () => {
    it('ignores positions, collection order and JSON object key order', () => {
        const graph = connectedGraph();
        graph.nodes[1].config = { nested: { a: 1, b: 2 } };
        const draft = structuredClone(graph);
        draft.nodes[1].position.y += 100;
        draft.nodes[1].config.nested = { b: 2, a: 1 };
        draft.nodes.reverse();
        expect(compare(graph, draft)).toEqual([]);
    });
    it('uses IDs for additions, removals and redirects, retaining the removed node name', () => {
        const graph = connectedGraph();
        const draft = structuredClone(graph);
        graph.nodes[1].config = { limit: 250 };
        draft.nodes[1].id = 'regional';
        draft.connections[0].target = 'regional';
        expect(compare(graph, draft)).toEqual([
            { kind: 'added', nodeId: 'regional', label: 'regional' },
            { kind: 'removed', label: 'approval', previousFields: [{ label: 'limit', value: '250' }] },
            { kind: 'changed', nodeId: 'start', label: 'connection', before: 'start → approval', after: 'start → regional' },
        ]);
    });
    it('reports the old and new step order for a reversed connection', () => {
        const graph = connectedGraph();
        const draft = structuredClone(graph);
        const edge = draft.connections[0];
        [edge.source, edge.target] = [edge.target, edge.source];
        expect(compare(graph, draft)).toEqual([
            { kind: 'changed', nodeId: 'approval', label: 'order', before: 'start → approval', after: 'approval → start' },
        ]);
    });
});
