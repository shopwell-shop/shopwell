/** @sw-package framework */
import { mount, type VueWrapper } from '@vue/test-utils';

describe('approval node field permissions', () => {
    it('edits a field from the selected schema and preserves the other rules', async () => {
        const parent = { field: 'form.vendor', access: 'readOnly', required: false };
        const legacy = { field: 'form.notes', access: 'editable', required: true };
        const config = { fields: [parent, legacy], assignees: [{ kind: 'core:initiator' }] };
        const node = { type: 'core:approval', config };
        const descriptor = { type: 'purchase:request', formSchemaId: 'purchase:v1' };
        const wrapper: VueWrapper = mount(await wrapTestComponent('sw-approval-flow-node-settings', { sync: true }), {
            props: {
                node,
                businessType: descriptor.type,
                formSchemaRef: descriptor.formSchemaId,
                businessTypes: [
                    { ...descriptor, formSchemaId: 'old', formSchema: '{"properties":{"obsolete":{}}}' },
                    {
                        ...descriptor,
                        formSchema: JSON.stringify({
                            properties: {
                                vendor: { title: 'Vendor', properties: { account: { title: 'Account' } } },
                                notes: { title: 'Notes' },
                                'vendor.account': { title: 'Ambiguous' },
                            },
                        }),
                    },
                ],
            },
            global: {
                provide: {
                    approvalDesignerService: { getAssigneeToggles: () => [], getAssigneeEditors: () => [] },
                    acl: { can: () => false },
                    repositoryFactory: { create: () => ({}) },
                },
                stubs: {
                    'sw-approval-flow-field-access': await wrapTestComponent('sw-approval-flow-field-access', {
                        sync: true,
                    }),
                    'mt-button': { template: '<button><slot/></button>' },
                    'mt-number-field': true,
                    'mt-select': true,
                    'mt-badge': true,
                    'mt-checkbox': {
                        props: ['checked', 'disabled'],
                        template: `<input type="checkbox" :checked="checked" :disabled="disabled"
                            @change="$emit('update:checked', $event.target.checked)">`,
                    },
                },
            },
        });
        const column = (field: string, access: string) =>
            wrapper.get<HTMLInputElement>(`input[name="approval-field-${field}-${access}"]`);
        const trigger = wrapper.get('button');
        expect(trigger.attributes('aria-expanded')).toBe('false');
        await trigger.trigger('click');
        expect(trigger.attributes('aria-expanded')).toBe('true');
        const account = column('form.vendor.account', 'readOnly');
        expect(wrapper.text()).not.toContain('obsolete');
        expect(wrapper.text()).not.toContain('Ambiguous');
        expect(column('form.notes', 'readOnly').element.checked).toBe(true);

        await column('form.vendor.account', 'hidden').setValue(true);
        const hidden = { field: 'form.vendor.account', access: 'hidden', required: false };
        expect(wrapper.emitted('update:configuration')?.at(-1)).toEqual([{ ...config, fields: [parent, legacy, hidden] }]);
        await wrapper.setProps({ node: { ...node, config: { ...config, fields: [parent, legacy, hidden] } } });
        await account.setValue(true);
        expect(wrapper.emitted('update:configuration')?.at(-1)).toEqual([
            { ...config, fields: [parent, legacy, { ...hidden, access: 'readOnly' }] },
        ]);
        await account.setValue(false);
        expect(wrapper.emitted('update:configuration')?.at(-1)).toEqual([config]);

        await wrapper.setProps({ readOnly: true });
        expect(account.attributes('disabled')).toBeDefined();
        wrapper.unmount();
    });
});
