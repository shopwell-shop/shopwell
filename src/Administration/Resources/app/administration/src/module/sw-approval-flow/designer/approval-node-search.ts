/** @sw-package framework */
import type { ApprovalDesignGraph } from '../approval-flow-design.types';
import type { ApprovalNodeView } from './approval-designer.service';

/** @private */
export function nodeSearchOptions(graph: ApprovalDesignGraph, views: Record<string, ApprovalNodeView>) {
    const nodes = [...graph.nodes].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
    const totals = new Map<string, number>();
    const options = nodes.map((node) => {
        const view = views[node.id];
        const label = view?.title ?? node.name ?? node.type;
        const ordinal = (totals.get(label) ?? 0) + 1;
        totals.set(label, ordinal);
        return { value: node.id, label, ordinal, icon: view?.icon ?? 'regular-square', description: view?.summary };
    });

    return options.map(({ ordinal, label, ...option }) => ({
        ...option,
        label: totals.get(label) === 1 ? label : `${label} · ${ordinal}/${totals.get(label)}`,
    }));
}
