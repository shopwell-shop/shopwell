/** @sw-package framework */
import type { ApprovalNodeDescriptor } from '../service/approval-flow-design.api.service';
import type { ApprovalDesignNode } from './approval-editor-session';

/** @private */
export function configuredNodePorts(
    descriptor: ApprovalNodeDescriptor,
    config: ApprovalDesignNode['config'],
    fixed: ApprovalDesignNode['ports'],
): ApprovalDesignNode['ports'] {
    if (!descriptor.outputPortsFrom) {
        return fixed;
    }

    const entries = Object.hasOwn(config, descriptor.outputPortsFrom) ? config[descriptor.outputPortsFrom] : [];
    if (!Array.isArray(entries)) {
        throw new Error(`Expected a list of outputs in ${descriptor.outputPortsFrom}`);
    }

    const ports = [...fixed];
    const ids = new Set(fixed.map((port) => port.id));
    for (const entry of entries) {
        const id = entry && typeof entry === 'object' && !Array.isArray(entry) ? entry.id : undefined;
        if (typeof id !== 'string' || !id || ids.has(id)) {
            throw new Error(`Each output in ${descriptor.outputPortsFrom} needs a distinct ID`);
        }

        ids.add(id);
        ports.push({ id, direction: 'output', channel: 'control', cardinality: 'one' });
    }

    return ports;
}
