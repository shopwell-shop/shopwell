/** @sw-package framework */
import type { ApprovalDesignGraph } from '../service/approval-flow-design.api.service';
import type { ApprovalDesignConnection } from './approval-editor-session';

/** @private */
export const PARALLEL_SPLIT = 'core:parallel-split';
/** @private */
export const PARALLEL_JOIN = 'core:parallel-join';

function traceBranch(entry: ApprovalDesignConnection, joinId: string, outgoing: Map<string, ApprovalDesignConnection[]>) {
    const nodes = new Set<string>();
    const exits: ApprovalDesignConnection[] = [];
    const pending = [entry];

    for (let index = 0; index < pending.length; index += 1) {
        const edge = pending[index];
        if (edge.target === joinId) {
            exits.push(edge);
            continue;
        }
        if (nodes.has(edge.target)) {
            continue;
        }

        const next = outgoing.get(edge.target);
        if (!next?.length) {
            return;
        }

        nodes.add(edge.target);
        pending.push(...next);
    }

    if (exits.length > 0) {
        return { entry, nodes, exits };
    }
}

/** @private */
export function findParallelRegion(document: ApprovalDesignGraph, splitId: string) {
    const split = document.nodes.find(({ id, type }) => id === splitId && type === PARALLEL_SPLIT);
    const join = document.nodes.find(({ id, type }) => id === split?.config.joinNodeId && type === PARALLEL_JOIN);
    if (!split || !join) {
        return;
    }

    const owners = document.nodes.filter(({ type, config }) => type === PARALLEL_SPLIT && config.joinNodeId === join.id);
    const entries = document.connections.filter(({ target }) => target === split.id);
    const continuations = document.connections.filter(({ source }) => source === join.id);
    if (owners.length !== 1 || entries.length !== 1 || continuations.length !== 1) {
        return;
    }

    const outgoing = new Map<string, ApprovalDesignConnection[]>();
    for (const edge of document.connections) {
        const connections = outgoing.get(edge.source) ?? [];
        connections.push(edge);
        outgoing.set(edge.source, connections);
    }

    const branches = [];
    const members = new Set([join.id]);
    for (const port of ['left', 'right']) {
        const exits = outgoing.get(split.id)?.filter(({ sourcePort }) => sourcePort === port) ?? [];
        const branch = exits.length === 1 ? traceBranch(exits[0], join.id, outgoing) : undefined;
        if (!branch || [...branch.nodes].some((id) => members.has(id) || id === split.id)) {
            return;
        }

        branches.push({ ...branch, port });
        branch.nodes.forEach((id) => members.add(id));
    }

    const hasExternalEntry = document.connections.some(
        ({ source, target }) => members.has(target) && source !== split.id && !members.has(source),
    );
    if (hasExternalEntry) {
        return;
    }

    members.add(split.id);
    return { incoming: entries[0], outgoing: continuations[0], branches, members };
}
