/** @sw-package framework */
import { flushPromises } from '@vue/test-utils';
import type { ApprovalDesignGraph } from '../../../approval-flow-design.types';
import ApprovalDesignerService from '../../../designer/approval-designer.service';
import { registerApprovalNode } from '../../../designer/approval-node.extension';
import { connectedGraph, createWrapper, definitionId, subflow } from './fixtures';

describe('approval assignee editors', () => {
    /**
     * @behavior
     * @see src/Core/Framework/ApprovalFlow/docs/public-surface.md
     * @seeException The versioned assignee editor contract covers settings, draft persistence and the node summary.
     */
    it('edits a registered source and restores its settings and canvas summary from the saved draft', async () => {
        const designer = new ApprovalDesignerService();
        registerApprovalNode(designer);
        designer.registerAssigneeEditor({
            kind: 'example:manager',
            version: '2.0.0',
            settingsComponent: 'example-manager-settings',
            summary: ([{ depth }]) => (typeof depth === 'number' ? `Manager level ${depth}` : ''),
        });
        const approval = { ...subflow, type: 'core:approval', key: 'core:approval@1.0.0' };
        const old = { kind: 'example:manager', version: '1.0.0', options: { team: 'finance' } };
        const fixed = { kind: 'core:users', userIds: ['finance'] };
        const source = { kind: 'example:manager', version: '2.0.0', options: { depth: 1 } };
        const document = connectedGraph();
        document.nodes[1].config.assignees = [old, source, fixed];
        const stubs = {
            'sw-approval-flow-node-settings': await wrapTestComponent('sw-approval-flow-node-settings', { sync: true }),
            'example-manager-settings': {
                props: ['options', 'disabled'],
                template: `<input class="manager-depth" type="number" :value="options[0]?.depth" :disabled="disabled"
                    @input="$emit('update:options', [{ depth: $event.target.valueAsNumber }])" />`,
            },
            'sw-approval-flow-canvas': {
                props: ['views'],
                template: `<button class="manager-card" @click="$emit('select-node', 'approval')">{{ views.approval?.summary }}</button>`,
            },
        };
        const { wrapper, saveDraft } = await createWrapper(true, document, [approval], undefined, { designer, stubs });
        saveDraft.mockResolvedValue({ definitionId, revision: 4, graphJson: '', diagnostics: [] });
        await wrapper.get('.manager-card').trigger('click');
        await wrapper.get('.manager-depth').setValue(3);
        expect(wrapper.get('.manager-card').text()).toContain('Manager level 3');
        await wrapper.get('button[variant="primary"]').trigger('click');
        await flushPromises();
        const saved = JSON.parse(saveDraft.mock.calls[0][2]) as ApprovalDesignGraph;
        expect(saved.nodes[1].config.assignees).toEqual([old, { ...source, options: { depth: 3 } }, fixed]);
        wrapper.unmount();

        const { wrapper: reopened } = await createWrapper(false, saved, [approval], undefined, { designer, stubs });
        await reopened.get('.manager-card').trigger('click');
        expect(reopened.get<HTMLInputElement>('.manager-depth').element.value).toBe('3');
        expect(reopened.get('.manager-depth').attributes('disabled')).toBeDefined();
        expect(reopened.get('.manager-card').text()).toContain('Manager level 3');
        reopened.unmount();
    });
});
