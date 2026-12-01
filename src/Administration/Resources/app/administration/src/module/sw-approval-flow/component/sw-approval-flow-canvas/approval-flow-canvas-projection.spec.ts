/** @sw-package framework */
import { createI18n } from 'vue-i18n';
import organizationZh from 'src/module/sw-organization/snippet/zh.json';
import approvalZh from '../../snippet/zh.json';
import type { ApprovalDesignGraph, ApprovalJsonValue } from '../../approval-flow-design.types';
import { connectionTools } from './approval-connection-tools';
import { APPROVAL_JOIN_ROUTER, branchBendPoints, projectGraph } from './approval-flow-canvas-projection';

jest.mock('../../acl', () => ({}));
jest.mock('src/module/sw-organization/acl', () => ({}));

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
    it('keeps insertion independent of extension actions on the same connection', () => {
        const insert = { label: 'Insert node', open: jest.fn() };
        const more = { label: 'Connection actions', open: jest.fn() };
        const control = (attribute: string, offset: number) => ({
            args: { distance: 18, offset, markup: [{ attrs: { [attribute]: 'route', tabindex: 0 } }] },
        });
        const plus = control('data-approval-insert', 0);
        expect(connectionTools('route', 18)).toBeUndefined();
        expect(connectionTools('route', 18, insert)?.items).toMatchObject([plus]);
        expect(connectionTools('route', 18, undefined, more)?.items).toMatchObject([
            control('data-approval-edge-actions', 0),
        ]);
        expect(connectionTools('route', 18, insert, more)).toMatchObject({
            local: true,
            items: [plus, control('data-approval-edge-actions', -24)],
        });
    });

    it('merges branches at the same input into one arrow and keeps an insertion point on each branch', () => {
        const insert = jest.fn();
        const { edges } = projectGraph(graph, {}, { connectionTools: insert });
        const [right, left, trunk] = edges;
        expect(edges).toHaveLength(3);
        expect(left.router).toBe(APPROVAL_JOIN_ROUTER);
        expect(left).toMatchObject({ attrs: { line: { targetMarker: null } } });
        expect(right).toMatchObject({ attrs: { line: { targetMarker: null } } });
        expect(left.target).toEqual(right.target);
        expect(trunk.source).toEqual(left.target);
        expect(trunk.target).toEqual({ cell: 'node:end', port: 'in' });
        expect(trunk.tools).toBeUndefined();
        expect(insert.mock.calls).toEqual([
            ['right-end', 18],
            ['left-end', 18],
        ]);
    });

    it('highlights only the recorded path, including its side of a shared rail and the common join', () => {
        const ports = ['low', 'medium', 'high'];
        const owner = graph.nodes[0];
        const document = {
            ...graph,
            nodes: [owner, { ...graph.nodes[2], position: { x: 0, y: 380 } }],
            connections: ports.map((port) => ({ ...graph.connections[1], id: port, sourcePort: port })),
        };
        const view = { [owner.id]: { title: 'Budget', outputOrder: ports } };
        const takenConnections = ['high'];
        const { edges } = projectGraph(document, view, { takenConnections });
        const segment = (id: string, taken: boolean) => ({ id, attrs: { root: { 'data-traversed': taken } } });
        expect(edges).toMatchObject([
            segment('connection:low', false),
            segment('connection:medium', false),
            segment('connection:high', true),
            segment('trunk:left', true),
            segment('rail:["left",1]', false),
            segment('rail:["left",2]', true),
            segment('tap:["left","low"]', false),
            segment('tap:["left","medium"]', false),
            segment('tap:["left","high"]', true),
            segment('join:["end","in"]', true),
        ]);

        const free = { ...document, meta: { ...document.meta, editingMode: 'free' as const } };
        expect(projectGraph(free, view, { takenConnections }).edges).toMatchObject([
            segment('connection:low', false),
            segment('connection:medium', false),
            segment('connection:high', true),
        ]);
    });

    it('keeps distinct input ports and free layouts separate', () => {
        const separate = { ...graph, connections: graph.connections.map((e) => ({ ...e, targetPort: e.id })) };
        expect(projectGraph(separate, {}).edges).toHaveLength(2);
        expect(projectGraph({ ...graph, meta: { ...graph.meta, editingMode: 'free' } }, {}).edges).toHaveLength(2);
    });

    it('projects even unconnected ordered outputs and preserves the saved graph', () => {
        const view = { title: 'Condition', outputOrder: ['extra', 'out'], outputLabels: { out: 'Default' } };
        const saved = JSON.stringify(graph);
        const { nodes, edges } = projectGraph(graph, { left: view });
        const [extra, fallback] = nodes.slice(graph.nodes.length);
        expect(extra.x).toBeLessThan(fallback.x!);
        expect(extra.data).toMatchObject({ output: 'extra', owner: 'left' });
        expect(edges[1].source).toMatchObject({ cell: fallback.id });
        expect(JSON.stringify(graph)).toBe(saved);
    });

    it.each([1, 3, 4])('draws each shared segment once for %i ordered outputs', (count) => {
        const outputs = Array.from({ length: count }, (_, index) => 'option-' + index);
        const owner = {
            ...graph.nodes[0],
            ports: outputs.map((id) => ({
                id,
                direction: 'output' as const,
                channel: 'control' as const,
                cardinality: 'one' as const,
            })),
        };
        const selected = outputs[0];
        const edge = { ...graph.connections[1], sourcePort: selected };
        const document = { ...graph, nodes: [owner, graph.nodes[2]], connections: [edge] };
        const view = { [owner.id]: { title: 'Decision', outputOrder: outputs } };
        const { nodes, edges } = projectGraph(document, view);
        const trunks = edges.filter(({ id }) => String(id).startsWith('trunk:'));
        const rail = edges.filter(({ id }) => String(id).startsWith('rail:'));
        const taps = edges.filter(({ id }) => String(id).startsWith('tap:'));
        expect(trunks).toHaveLength(1);
        expect(taps).toHaveLength(count);
        expect(trunks[0]).toMatchObject({ attrs: { root: { pointerEvents: 'none' } } });
        const center = (node: (typeof nodes)[number]) => (node.x ?? 0) + (node.width ?? 0) / 2;
        const trunkX = center(nodes[0]);
        const cards = nodes.slice(document.nodes.length);
        const junctions = [...new Set([trunkX, ...cards.map(center)])].sort((a, b) => a - b);
        expect(rail.map(({ source, target }) => [source, target])).toEqual(
            junctions.slice(1).map((x, index) => [
                { x: junctions[index], y: 94 },
                { x, y: 94 },
            ]),
        );
        taps.forEach((tap, index) => {
            expect(tap).toMatchObject({
                data: { output: outputs[index] },
            });
        });
        expect(edges[0].source).toEqual({ cell: cards[0].id, port: selected });
        cards.forEach((card, index) => {
            expect(card).toMatchObject({ ports: { items: [{ id: outputs[index], group: 'output' }] } });
        });
        expect(nodes[0].ports).toMatchObject({ items: [] });
        const free = projectGraph({ ...document, meta: { ...document.meta, editingMode: 'free' } }, view);
        expect(free.edges).toHaveLength(1);
        expect(free.nodes[0].ports).toMatchObject({ items: outputs.map((id) => ({ id, group: 'output' })) });
    });

    it('reserves room for an ordered decision below a serial reviewer and leaves a shared end in place', () => {
        const nodes = [
            'outer',
            'review',
            'inner',
            'extra',
            'end',
        ].map((id, index) => ({
            ...graph.nodes[0],
            id,
            position: { x: 0, y: 152 * index },
        }));
        const edge = (source: string, sourcePort: string, target: string) => ({
            ...graph.connections[0],
            id: source + '-' + sourcePort,
            source,
            sourcePort,
            target,
        });
        const connections = [
            edge('outer', 'domestic', 'end'),
            edge('outer', 'foreign', 'review'),
            edge('review', 'out', 'inner'),
            edge('inner', 'high', 'extra'),
            edge('inner', 'fallback', 'end'),
            edge('extra', 'out', 'end'),
        ];
        const views = {
            outer: { title: 'Currency', outputOrder: ['domestic', 'foreign'] },
            inner: { title: 'Amount', outputOrder: ['high', 'fallback'] },
        };
        const document = { ...graph, nodes, connections };
        let cells = projectGraph(document, views);
        const center = (id: string) => {
            const cell = cells.nodes.find((item) => item.id === id)!;
            return (cell.x ?? 0) + (cell.width ?? 0) / 2;
        };
        const branch = (owner: string, port: string) => center('branch:' + JSON.stringify([owner, port]));
        expect(center('node:review')).toBe(branch('outer', 'foreign'));
        expect(center('node:inner')).toBe(center('node:review'));
        expect(center('node:extra')).toBe(branch('inner', 'high'));
        expect(branch('outer', 'domestic')).toBeLessThan(branch('inner', 'high'));
        expect(branch('inner', 'high')).toBeLessThan(branch('inner', 'fallback'));
        expect(center('node:end')).toBe(center('node:outer'));

        cells = projectGraph(document, { ...views, outer: { ...views.outer, outputOrder: ['foreign', 'domestic'] } });
        expect(center('node:review')).toBe(branch('outer', 'foreign'));
        expect(center('node:extra')).toBe(branch('inner', 'high'));
        expect(branch('inner', 'fallback')).toBeLessThan(branch('outer', 'domestic'));
    });

    it('separates a shared reviewer from an adjacent reviewer aligned under a branch', () => {
        const decision = { ...graph.nodes[0], id: 'decision', position: { x: 0, y: 0 } };
        const shared = { ...graph.nodes[0], id: 'shared', position: { x: 94, y: 152 } };
        const reviewer = { ...shared, id: 'review', position: { x: 352, y: 152 } };
        const nodes = [decision, shared, reviewer];
        const outputs = ['small', 'foreign', 'fallback'];
        const connections = outputs.map((port) => ({
            ...graph.connections[0],
            id: port,
            source: decision.id,
            sourcePort: port,
            target: port === 'foreign' ? reviewer.id : shared.id,
        }));
        const draft = { ...graph, nodes, connections };
        const views = { decision: { title: 'Decision', outputOrder: outputs } };
        const cards = projectGraph(draft, views)
            .nodes.slice(1, 3)
            .sort((left, right) => left.x! - right.x!);
        expect(cards[1].x! - (cards[0].x! + cards[0].width!)).toBeGreaterThan(0);
        const adjacent = { decision: { ...views.decision, outputOrder: ['small', 'fallback', 'foreign'] } };
        const reordered = projectGraph(draft, adjacent).nodes;
        const center = (id: string) => {
            const card = reordered.find((node) => node.id === id)!;
            return card.x! + card.width! / 2;
        };
        const branches = ['small', 'fallback'].map((id) => center('branch:' + JSON.stringify([decision.id, id])));
        expect(center('node:shared')).toBe((branches[0] + branches[1]) / 2);
        expect(shared.position).toEqual({ x: 94, y: 152 });
    });

    it('places the label beside the insertion button on a vertical branch', () => {
        const aligned = { ...graph, nodes: graph.nodes.map((node) => ({ ...node, position: { ...node.position, x: 0 } })) };
        const { edges } = projectGraph(aligned, { right: { title: 'Condition', outputLabels: { out: 'Routine' } } });
        expect(edges[0].labels).toMatchObject([
            {
                position: { distance: 0.5, offset: { x: 20, y: 0 } },
                attrs: { label: { textAnchor: 'start' } },
            },
        ]);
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
    it('places a decorative flow icon before the title and description of each ordered branch', () => {
        const view = { title: 'Budget', outputOrder: ['out', 'fallback'], outputDescriptions: { out: 'Under the limit' } };
        const { nodes } = projectGraph(graph, { left: view });
        const cards = nodes.slice(graph.nodes.length);
        expect(cards).toHaveLength(2);
        for (const card of cards) {
            expect(card.attrs).toMatchObject({
                symbol: { x: 12, y: 18, width: 16, height: 16, pointerEvents: 'none' },
                icon: { 'data-approval-node-icon': 'regular-sitemap' },
                label: { refX: 36 },
                description: { refX: 36 },
            });
        }
    });

    /** @characterization */
    it('centers a terminal title alone and puts progress on a separate line when present', () => {
        const terminal = { title: '发起申请', shape: 'terminal' as const };
        const { nodes } = projectGraph(graph, { left: terminal, end: { ...terminal, summary: '已完成' } });
        const title = nodes[0].attrs?.title;
        const progress = nodes[2].attrs;

        expect(title?.y).toBe(Number(nodes[0].height) / 2);
        expect(progress?.title?.y).toBeLessThan(Number(title?.y));
        expect(progress?.summary?.y).toBeGreaterThan(Number(title?.y));
        expect(progress?.summary?.x).toBe(progress?.title?.x);
        expect(progress?.summary?.textWrap).toEqual(progress?.title?.textWrap);
    });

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

describe('approval canvas reviewer summaries', () => {
    const { t } = createI18n({
        legacy: false,
        locale: 'zh',
        messages: { zh: { ...approvalZh, ...organizationZh, example: { auditor: '审计员' } } },
    }).global;

    beforeAll(async () => {
        await import('../../index');
        await import('src/module/sw-organization');
        Shopwell.Service('approvalDesignerService').registerAssigneeToggle({
            kind: 'example:auditor',
            version: '1.0.0',
            labelSnippet: 'example.auditor',
        });
    });

    function approvalCard(assignees: ApprovalJsonValue[]) {
        const node = { ...graph.nodes[0], config: { assignees } };
        const presentation = Shopwell.Service('approvalDesignerService').getNode('core:approval@1.0.0');
        const view = presentation?.view?.(node, (key, count) => t(key, count ?? 1));

        return projectGraph({ ...graph, nodes: [node], connections: [] }, { [node.id]: { title: '审批', ...view } })
            .nodes[0];
    }

    it('shows each selected rule and counts unique configured users and roles', () => {
        const card = approvalCard([
            { kind: 'core:users', userIds: ['one', 'two'] },
            { kind: 'core:users', userIds: ['one'] },
            { kind: 'acl:roles', version: '1.0.0', options: { roleIds: ['finance'] } },
            { kind: 'acl:roles', version: '1.0.0', options: { roleIds: ['finance'] } },
            { kind: 'organization:direct-supervisor', version: '1.0.0', options: {} },
            { kind: 'organization:department-leaders', version: '1.0.0', options: {} },
        ]);
        const summary = '已选 2 人 · 1 个角色 · 直属上级 · 主部门负责人';

        expect(card.attrs?.summary?.text).toBe(summary);
        expect(card.attrs?.root?.title).toBe(summary);
        expect(card.attrs?.body?.['aria-description']).toBe(summary);
    });

    it('uses the registered label for plugins and keeps unrecognised versions visible', () => {
        const card = approvalCard([
            { kind: 'core:users' },
            { kind: 'core:initiator', version: '1.0.0', options: {} },
            { kind: 'example:auditor', version: '1.0.0', options: {} },
            { kind: 'organization:direct-supervisor', version: '2.0.0', options: {} },
        ]);

        expect(card.attrs?.summary?.text).toBe('流程发起人 · 审计员 · 按规则确定审批人');
    });

    it('keeps the empty-state prompt for an unconfigured draft', () => {
        const card = approvalCard([
            { kind: 'core:users' },
            { kind: 'acl:roles', version: '1.0.0', options: {} },
        ]);

        expect(card.attrs?.summary?.text).toBe('未设置审批人');
    });
});
