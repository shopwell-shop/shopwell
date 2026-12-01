/** @sw-package framework */
import type { ApprovalDesignGraph } from '../approval-flow-design.types';
import type { ApprovalDesignConnection, ApprovalDesignNode } from './approval-editor-session';

type Change = {
    kind: 'added' | 'removed' | 'changed';
    label: string;
    nodeId?: string;
    previousFields?: { label: string; value: string }[];
    before?: string;
    after?: string;
};
type Description = {
    title: string;
    summary?: string;
    fields?: Record<string, { label: string; value?: string }>;
    outputLabels?: Record<string, string>;
};
type Snapshot = { graph: ApprovalDesignGraph; views: ReadonlyMap<string, Description> };
type Label = (field: string) => string;
type Value = { raw: unknown; text?: string };

function valueText(raw: unknown): string | undefined {
    return typeof raw === 'string' ? raw : JSON.stringify(raw);
}

function changed(label: string, before: Value, after: Value, nodeId?: string): Change[] {
    if (Shopwell.Utils.types.isEqual(before.raw, after.raw)) {
        return [];
    }

    // Two configurations can share a display label, for example two different groups of three reviewers.
    const distinct = before.text !== after.text;
    return [
        {
            kind: 'changed',
            label,
            nodeId,
            before: (distinct ? before.text : undefined) ?? valueText(before.raw),
            after: (distinct ? after.text : undefined) ?? valueText(after.raw),
        },
    ];
}

function describe(node: ApprovalDesignNode, snapshot: Snapshot) {
    const view = snapshot.views.get(node.id) ?? { title: node.name ?? node.type };
    return { node, view };
}

function nodeChanges(previous: ReturnType<typeof describe>, current: ReturnType<typeof describe>, label: Label) {
    const { node, view } = current;
    const old = previous.node;
    const title = (field: string) => view.title + ' · ' + field;
    const changes = [
        ...changed(
            title(label('name')),
            { raw: old.name, text: previous.view.title },
            { raw: node.name, text: view.title },
            node.id,
        ),
        ...changed(
            title(label('type')),
            { raw: old.type + '@' + old.typeVersion },
            { raw: node.type + '@' + node.typeVersion },
            node.id,
        ),
        ...changed(title(label('ports')), { raw: old.ports }, { raw: node.ports }, node.id),
        ...changed(title(label('extensions')), { raw: old.extensions }, { raw: node.extensions }, node.id),
    ];
    for (const field of new Set([...Object.keys(old.config), ...Object.keys(node.config)])) {
        const from = previous.view.fields?.[field];
        const to = view.fields?.[field];
        changes.push(
            ...changed(
                title(to?.label ?? from?.label ?? field),
                { raw: old.config[field], text: from?.value },
                { raw: node.config[field], text: to?.value },
                node.id,
            ),
        );
    }
    return changes;
}

function route(edge: ApprovalDesignConnection, snapshot: Snapshot) {
    const { source, sourcePort, target, targetPort } = edge;
    const sourceView = snapshot.views.get(source);
    const text = [
        sourceView?.title ?? source,
        sourceView?.outputLabels?.[sourcePort],
        snapshot.views.get(target)?.title ?? target,
    ];
    return {
        raw: [
            source,
            sourcePort,
            target,
            targetPort,
        ],
        text: text.filter(Boolean).join(' → '),
    };
}

function connectionChanges(previous: Snapshot, draft: Snapshot, label: Label) {
    const changes: Change[] = [];
    const oldEdges = new Map(previous.graph.connections.map((edge) => [edge.id, edge]));
    for (const edge of draft.graph.connections) {
        const old = oldEdges.get(edge.id);
        const after = route(edge, draft);
        if (!old) {
            changes.push({ kind: 'added', label: after.text, nodeId: edge.source });
            continue;
        }
        oldEdges.delete(edge.id);
        const reversed = old.source === edge.target && old.target === edge.source;
        changes.push(
            ...changed(label(reversed ? 'order' : 'connection'), route(old, previous), after, edge.source),
            ...changed(
                after.text + ' · ' + label('condition'),
                { raw: old.condition },
                { raw: edge.condition },
                edge.source,
            ),
            ...changed(
                after.text + ' · ' + label('extensions'),
                { raw: old.extensions },
                { raw: edge.extensions },
                edge.source,
            ),
        );
    }
    for (const old of oldEdges.values()) {
        changes.push({ kind: 'removed', label: route(old, previous).text });
    }
    return changes;
}

/** Compare the saved definitions, independently of compiler artifacts or canvas positions. @private */
export function publicationChanges(previous: Snapshot, draft: Snapshot, translate: Label) {
    const label = (key: string) => translate('sw-approval-flow.review.' + key);
    const changes = [
        ...changed(label('flowName'), { raw: previous.graph.meta.name }, { raw: draft.graph.meta.name }),
        ...changed(label('form'), { raw: previous.graph.meta.formSchemaRef }, { raw: draft.graph.meta.formSchemaRef }),
        ...changed(label('extensions'), { raw: previous.graph.extensions }, { raw: draft.graph.extensions }),
    ];
    const oldNodes = new Map(previous.graph.nodes.map((node) => [node.id, node]));
    for (const node of draft.graph.nodes) {
        const current = describe(node, draft);
        const old = oldNodes.get(node.id);
        if (old) {
            oldNodes.delete(node.id);
            changes.push(...nodeChanges(describe(old, previous), current, label));
        } else {
            changes.push({ kind: 'added', label: current.view.title, nodeId: node.id });
        }
    }
    for (const node of oldNodes.values()) {
        const { view } = describe(node, previous);
        const previousFields = Object.entries(node.config).map(([field, value]) => ({
            label: view.fields?.[field]?.label ?? field,
            value: view.fields?.[field]?.value ?? valueText(value) ?? '',
        }));
        changes.push({ kind: 'removed', label: view.title, previousFields });
    }
    return changes.concat(connectionChanges(previous, draft, label));
}
