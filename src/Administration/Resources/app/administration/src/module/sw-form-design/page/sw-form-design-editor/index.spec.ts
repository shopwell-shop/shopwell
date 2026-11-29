/** @sw-package framework */
import { flushPromises, shallowMount, type VueWrapper } from '@vue/test-utils';
import type { FormField } from '../../form-layout';

const field = { key: 'recipient', label: 'Recipient', kind: 'string', required: true };
const catalog = {
    templates: [],
    palette: {
        'travel:airport': {
            snippet: 'travel.airport',
            icon: 'regular-globe',
            groupSnippet: 'travel.fields',
            illustration: '/travel/airport.svg',
        },
    },
    controls: {
        string: { type: 'string' },
        'travel:flag': { type: 'boolean' },
        'travel:airport': {
            type: 'string',
            previewComponent: 'travel-airport-preview',
            settingsComponent: 'travel-airport-settings',
        },
    },
};

async function createEditor(rows: FormField[][] = [[{ ...field }]]) {
    const save = jest.fn().mockResolvedValue(3);
    const draft = { revision: 2, design: { name: 'Travel', rows } };
    const wrapper: VueWrapper = shallowMount(await wrapTestComponent('sw-form-design-editor', { sync: true }), {
        props: { id: 'draft' },
        global: {
            provide: {
                acl: { can: () => true },
                formDesignApiService: { catalog: jest.fn().mockResolvedValue(catalog), save },
                repositoryFactory: { create: () => ({ get: jest.fn().mockResolvedValue(draft) }) },
            },
            stubs: {
                'sw-page': { template: '<div><slot name="content"/></div>' },
                'router-link': true,
                'mt-button': { template: '<button><slot/></button>' },
                'mt-icon': true,
                'mt-text-field': true,
                'mt-switch': true,
                'mt-search': {
                    props: ['size', 'modelValue'],
                    template: `<input class="control-search" @input="$emit('update:modelValue', $event.target.value)" />`,
                },
                'mt-select': {
                    props: ['modelValue'],
                    template: `<button class="choose-source" @click="$emit('update:modelValue', 'seal')" />`,
                },
                'sw-boolean-select': {
                    props: ['modelValue'],
                    template: `<button class="choose-answer" @click="$emit('update:modelValue', false)" />`,
                },
                'mt-tabs': { template: `<button @click="$emit('new-item-active', 'outline')">Structure</button>` },
                'sw-form-design-control-palette': await wrapTestComponent('sw-form-design-control-palette', { sync: true }),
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

    it('saves a visibility condition using a registered boolean field as its source', async () => {
        const flag = { key: 'seal', label: 'Requires seal', kind: 'travel:flag', required: false };
        const { wrapper, save } = await createEditor([[{ ...field }], [flag]]);
        const settings = wrapper.get('.sw-form-design-editor__settings');
        await settings.get('.choose-source').trigger('click');
        await settings.get('.choose-answer').trigger('click');
        await wrapper.get('.sw-form-design-editor__document-actions button').trigger('click');
        expect(save).toHaveBeenCalledWith('draft', 2, {
            name: 'Travel',
            rows: [[{ ...field, visibleWhen: { source: 'seal', equals: false } }], [flag]],
        });
        wrapper.unmount();
    });

    it('finds and drags a registered control onto the empty canvas, then undoes the insertion', async () => {
        const { wrapper } = await createEditor([]);
        const search = wrapper.get('.control-search');
        await search.setValue('unknown');
        expect(wrapper.find('.sw-form-design-control-palette__card').exists()).toBe(false);
        await search.setValue('Airport');
        const tile = wrapper.get('.sw-form-design-control-palette__card');
        expect(wrapper.get('.sw-form-design-control-palette__group h4').text()).toBe('travel.fields');
        const thumbnail = tile.get('img');
        expect(thumbnail.attributes('src')).toContain('travel/airport.svg');
        expect(thumbnail.attributes('draggable')).toBe('false');
        await thumbnail.trigger('error');
        expect(tile.find('img').exists()).toBe(false);
        expect(tile.get('mt-icon-stub').attributes('name')).toBe('regular-globe');
        const dataTransfer = { setData: jest.fn() };
        await tile.trigger('dragstart', { dataTransfer });
        const end = wrapper.get('.sw-form-design-editor__drop-area');
        await end.trigger('dragover', { dataTransfer });
        expect(end.classes()).toContain('is-active');
        await end.trigger('drop', { dataTransfer });
        expect(wrapper.find('.airport-settings').exists()).toBe(true);
        expect(wrapper.findAll('article .sw-form-design-editor__field')).toHaveLength(1);
        await wrapper.get('button[aria-label="sw-form-design.undo"]').trigger('click');
        expect(wrapper.findAll('article .sw-form-design-editor__field')).toHaveLength(0);
        wrapper.unmount();
    });

    it('adds a registered plugin control and saves settings from its panel to the field shown on the canvas', async () => {
        const { wrapper, save } = await createEditor();
        await wrapper.get('.sw-form-design-control-palette__card').trigger('click');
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
