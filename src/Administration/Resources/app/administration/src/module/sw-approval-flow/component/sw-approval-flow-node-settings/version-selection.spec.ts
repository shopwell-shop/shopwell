/** @sw-package framework */
import { shallowMount, type VueWrapper } from '@vue/test-utils';

describe('approval start node', () => {
    it('selects the exact published schema when one form has multiple versions', async () => {
        const type = 'form:leave';
        const versions = ['1.0.0', '2.0.0'].map((version) => ({
            type,
            version,
            label: 'Annual leave',
            key: `${type}@${version}`,
            formSchemaId: `urn:leave:${version}`,
        }));
        const wrapper: VueWrapper = shallowMount(await wrapTestComponent('sw-approval-flow-node-settings', { sync: true }), {
            props: {
                node: { type: 'core:start', config: { businessType: type } },
                businessTypes: versions,
                formSchemaRef: versions[0].formSchemaId,
            },
            global: {
                provide: { acl: {}, repositoryFactory: {}, approvalDesignerService: {} },
                stubs: {
                    'mt-select': {
                        props: ['modelValue', 'options', 'disabled'],
                        template: `<select :value="modelValue" :disabled="disabled" @change="$emit('update:modelValue', $event.target.value)">
                            <option v-for="item in options" :key="item.value" :value="item.value">{{ item.label }}</option>
                        </select>`,
                    },
                },
            },
        });
        const select = wrapper.get('select');
        expect(select.element.value).toBe(versions[0].key);
        expect(select.text()).toContain('Annual leave · 2.0.0');
        await select.setValue(versions[1].key);
        expect(wrapper.emitted('select-business')).toEqual([[type, versions[1].formSchemaId]]);
        await wrapper.setProps({ formSchemaRef: versions[1].formSchemaId, readOnly: true });
        expect(select.element.value).toBe(versions[1].key);
        expect(select.element.disabled).toBe(true);
        wrapper.unmount();
    });
});
