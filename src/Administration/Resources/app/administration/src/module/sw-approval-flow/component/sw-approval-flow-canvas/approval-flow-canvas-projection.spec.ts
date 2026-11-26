/** @sw-package framework */
import type { ApprovalDesignGraph } from '../../service/approval-flow-design.api.service';
import { APPROVAL_BRANCH_ROUTER, branchBendPoints, projectGraph } from './approval-flow-canvas-projection';

const graph: ApprovalDesignGraph = {
    schemaVersion: '1.0.0',
    id: 'branches',
    meta: { name: 'Branches', editingMode: 'oa', formSchemaRef: '' },
    nodes: [
        {
            id: 'left',
            type: 'core:approval',
            typeVersion: '1.0.0',
            config: {},
            ports: [],
            position: { x: -176, y: 0 },
            extensions: {},
        },
        {
            id: 'right',
            type: 'core:approval',
            typeVersion: '1.0.0',
            config: {},
            ports: [],
            position: { x: 176, y: 0 },
            extensions: {},
        },
        {
            id: 'end',
            type: 'core:end',
            typeVersion: '1.0.0',
            config: {},
            ports: [],
            position: { x: 0, y: 152 },
            extensions: {},
        },
    ],
    connections: [
        {
            id: 'right-end',
            source: 'right',
            sourcePort: 'out',
            target: 'end',
            targetPort: 'in',
            condition: { kind: 'always' },
            extensions: {},
        },
        {
            id: 'left-end',
            source: 'left',
            sourcePort: 'out',
            target: 'end',
            targetPort: 'in',
            condition: { kind: 'always' },
            extensions: {},
        },
    ],
    layout: { algorithm: 'core:layered', nodes: [] },
    extensions: {},
};

describe('approval canvas connections', () => {
    it('routes branches above the target with separate anchors on the same registered input', () => {
        const { edges } = projectGraph(graph, {});
        const [right, left] = edges;

        expect(left.router).toBe(APPROVAL_BRANCH_ROUTER);
        expect(left.target).toMatchObject({ cell: 'node:end', port: 'in', anchor: { name: 'center', args: { dx: -18 } } });
        expect(right.target).toMatchObject({ cell: 'node:end', port: 'in', anchor: { name: 'center', args: { dx: 18 } } });
    });

    it('bends crossing lanes between the cards for either direction', () => {
        const end = { x: 120, y: 240 };

        expect(branchBendPoints({ x: 32, y: 144 }, end)).toEqual([
            { x: 32, y: 192 },
            { x: 120, y: 192 },
        ]);
        expect(branchBendPoints({ x: 208, y: 144 }, end)).toEqual([
            { x: 208, y: 192 },
            { x: 120, y: 192 },
        ]);
        expect(branchBendPoints({ x: 120, y: 144 }, end)).toEqual([]);
    });

    it('gives a single connection its standard input anchor in free mode', () => {
        const document = { ...graph, meta: { ...graph.meta, editingMode: 'free' }, connections: [graph.connections[0]] };
        const { edges } = projectGraph(document, {});

        expect(edges[0].router).toBe('orth');
        expect(edges[0].target).toEqual({ cell: 'node:end', port: 'in' });
    });
});

describe('approval canvas node icons', () => {
    it('places each registered Meteor icon on its own card, including terminals', () => {
        const { nodes } = projectGraph(graph, {
            left: { title: 'Approval', icon: 'regular-check-circle' },
            right: { title: 'Parallel', icon: 'regular-sitemap' },
            end: { title: 'End', icon: 'regular-flag', shape: 'terminal' },
        });

        expect(nodes.map((node) => node.attrs?.icon?.['data-approval-node-icon'])).toEqual([
            'regular-check-circle',
            'regular-sitemap',
            'regular-flag',
        ]);
        expect(nodes[2].attrs?.symbol).toMatchObject({ width: 16, height: 16, 'pointer-events': 'none' });
    });
});
