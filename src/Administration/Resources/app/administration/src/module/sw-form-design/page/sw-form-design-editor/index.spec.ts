/** @sw-package framework */
import { flushPromises, shallowMount, type VueWrapper } from '@vue/test-utils';

const field = { key: 'recipient', label: 'Recipient', kind: 'string', required: true };
const catalog = {
    templates: [],
    palette: { 'travel:airport': { snippet: 'travel.airport', icon: 'regular-globe' } },
    controls: {
        string: { type: 'string' },
        'travel:airport': {
            type: 'string',
            previewComponent: 'travel-airport-preview',
            settingsComponent: 'travel-airport-settings',
        },
    },
};

async function createEditor() {
    const save = jest.fn().mockResolvedValue(3);
    const draft = { revision: 2, design: { name: 'Travel', rows: [[{ ...field }]] } };
    const wrapper: VueWrapper = shallowMount(await wrapTestComponent('sw-form-design-editor', { sync: true }), {
        props: { id: 'draft' },
        global: {
            provide: {
                acl: { can: () => true },
                formDesignApiService: { catalog: jest.fn().mockResolvedValue(catalog), save },
                repositoryFactory: { create: () => ({ get: jest.fn().mockResolvedValue(draft) }) },
            },
            directives: { droppable: {}, draggable: {} },
            stubs: {
                'sw-page': { template: '<div><slot name="content"/></div>' },
                'router-link': true,
                'mt-button': { template: '<button><slot/></button>' },
                'mt-icon': true,
                'mt-text-field': true,
                'mt-switch': true,
                'mt-tabs': { template: `<button @click="$emit('new-item-active', 'outline')">Structure</button>` },
                'sw-form-design-field': await wrapTestComponent('sw-form-design-field', { sync: true }),
                'sw-form-design-settings': await wrapTestComponent('sw-form-design-settings', { sync: true }),
                'travel-airport-preview': {
                    props: ['field'],
                    template: '<span class="airport-preview">{{ field.settings?.airports?.join() }}</span>',
                },
                'travel-airport-settings': {
                    props: ['modelValue', 'disabled'],
                    template: `<button class="airport-settings" :disabled="disabled" @click="$emit('update:modelValue', { airports: ['SHA'] })">SHA</button>`,
                },
            },
        },
    });
    await flushPromises();
    return { wrapper, save };
}

describe('form design workspace', () => {
    it('opens the desktop canvas and restores field settings from the structure panel', async () => {
        const { wrapper } = await createEditor();
        expect(wrapper.get('main').classes()).toContain('is-desktop');
        await wrapper.get('.sw-form-design-editor__inspector button').trigger('click');
        expect(wrapper.find('.sw-form-design-editor__inspector').exists()).toBe(false);
        await wrapper.get('.sw-form-design-editor__library-tabs').trigger('click');
        await wrapper.get('.sw-form-design-editor__outline button').trigger('click');
        expect(wrapper.get('.sw-form-design-editor__properties mt-text-field-stub').attributes('model-value')).toBe(
            field.label,
        );
        wrapper.unmount();
    });

    it('adds a registered plugin control and saves settings from its panel to the field shown on the canvas', async () => {
        const { wrapper, save } = await createEditor();
        await wrapper.get('.sw-form-design-editor__palette button').trigger('click');
        await wrapper.get('.airport-settings').trigger('click');
        expect(wrapper.get('.airport-preview').text()).toBe('SHA');
        await wrapper.get('.sw-form-design-editor__document-actions button').trigger('click');
        expect(save).toHaveBeenCalledWith('draft', 2, {
            name: 'Travel',
            rows: [[field], [expect.objectContaining({ kind: 'travel:airport', settings: { airports: ['SHA'] } })]],
        });
        wrapper.unmount();
    });
});
