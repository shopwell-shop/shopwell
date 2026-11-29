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
        'travel#purpose': { type: 'string', visibilityOptionsSetting: 'choices' },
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
                'mt-number-field': {
                    props: ['size', 'modelValue'],
                    template: `<input class="column-width" :value="modelValue"
                        @change="$emit('update:modelValue', Number($event.target.value))" />`,
                },
                'mt-switch': true,
                'mt-search': {
                    props: ['size', 'modelValue'],
                    template: `<input class="control-search" @input="$emit('update:modelValue', $event.target.value)" />`,
                },
                'mt-select': {
                    props: ['modelValue', 'options', 'label'],
                    template: `<select :aria-label="label" :value="modelValue" @change="$emit('update:modelValue', $event.target.value)">
                        <option value=""></option><option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
                    </select>`,
                },
                'sw-boolean-select': {
                    props: ['modelValue'],
                    template: `<button class="choose-answer" :data-answer="String(modelValue)" @click="$emit('update:modelValue', false)" />`,
                },
                'mt-tabs': {
                    props: ['items'],
                    template: `<div><button v-for="item in items" :key="item.name" :data-tab="item.name"
                        @click="$emit('new-item-active', item.name)">{{ item.label }}</button></div>`,
                },
                'sw-form-design-section': await wrapTestComponent('sw-form-design-section', { sync: true }),
                'sw-form-design-placement': await wrapTestComponent('sw-form-design-placement', { sync: true }),
                'sw-form-design-row-settings': await wrapTestComponent('sw-form-design-row-settings', { sync: true }),
                'sw-form-design-control-palette': await wrapTestComponent('sw-form-design-control-palette', { sync: true }),
                'sw-form-design-row': await wrapTestComponent('sw-form-design-row', { sync: true }),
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
        await wrapper.get('[data-tab="outline"]').trigger('click');
        await wrapper.get('.sw-form-design-editor__outline button').trigger('click');
        expect(wrapper.get('.sw-form-design-editor__properties mt-text-field-stub').attributes('model-value')).toBe(
            field.label,
        );
        wrapper.unmount();
    });

    it('stacks an extension field and sets its shared column width without changing its settings', async () => {
        const airport = { ...field, key: 'airport', kind: 'travel:airport', settings: { airports: ['SHA'] } };
        const city = { ...field, key: 'city' };
        const { wrapper, save } = await createEditor([[field, city, airport]]);
        await wrapper.get('[aria-label="Recipient"].sw-form-design-editor__select').trigger('click');
        await wrapper.get('[data-tab="layout"]').trigger('click');
        const layout = wrapper.get('.sw-form-design-row-settings');
        await layout.get('[data-preset="stackRight"]').trigger('click');
        const columns = wrapper.findAll('.sw-form-design-row__column');
        expect(columns).toHaveLength(2);
        expect(columns[1].findAll('.sw-form-design-editor__field')).toHaveLength(2);
        await layout.get('.column-width').setValue('60');
        await wrapper.get('.sw-form-design-editor__document-actions button').trigger('click');
        expect(save).toHaveBeenCalledWith('draft', 2, {
            name: 'Travel',
            rows: [
                [
                    { ...field, width: 60 },
                    { ...city, width: 40 },
                    { ...airport, stacked: true },
                ],
            ],
        });
        wrapper.unmount();
    });

    it('places the selected field from the canvas and cancels without changing the draft', async () => {
        const note = { ...field, key: 'notes', label: 'Notes' };
        const { wrapper, save } = await createEditor([[field], [note]]);
        const move = () => wrapper.get('button[aria-label="sw-form-design.row.move"]');
        await move().trigger('click');
        const picker = () => wrapper.get('.sw-form-design-placement');
        await picker().trigger('keydown.esc');
        expect(wrapper.find('.sw-form-design-placement').exists()).toBe(false);
        expect(wrapper.get('.sw-form-design-editor__document-actions button').attributes('disabled')).toBeDefined();
        await move().trigger('click');
        await picker().get('button[aria-label="sw-form-design.position.after"]').trigger('click');
        expect(wrapper.findAll('.sw-form-design-row__column')).toHaveLength(1);
        await wrapper.get('.sw-form-design-editor__document-actions button').trigger('click');
        expect(save).toHaveBeenCalledWith('draft', 2, { name: 'Travel', rows: [[note, { ...field, stacked: true }]] });
        wrapper.unmount();
    });

    it('moves a field to an empty section, dissolves the section and restores it in one undo step', async () => {
        const note = { ...field, key: 'notes', label: 'Notes' };
        const { wrapper, save } = await createEditor([[field], [note]]);
        const add = () => wrapper.get('.sw-form-design-editor__add-section button');
        const groups = () => wrapper.findAll('.sw-form-design-editor__section');
        await add().trigger('click');
        await add().trigger('click');
        await wrapper.get('.sw-form-design-editor__select[aria-label="Notes"]').trigger('click');
        await wrapper.get('button[aria-label="sw-form-design.row.move"]').trigger('click');
        await wrapper.findAll('button[aria-label="sw-form-design.section.end"]')[1].trigger('click');
        expect(groups()[1].get('.sw-form-design-editor__select').attributes('aria-label')).toBe('Notes');
        await groups()[1].get('button[aria-label="sw-form-design.section.up"]').trigger('click');
        expect(groups()[0].get('.sw-form-design-editor__select').attributes('aria-label')).toBe('Notes');
        await groups()[0].get('button[aria-label="sw-form-design.section.dissolve"]').trigger('click');
        expect(groups()).toHaveLength(1);
        expect(groups()[0].findAll('.sw-form-design-editor__field')).toHaveLength(2);
        await wrapper.get('button[aria-label="sw-form-design.undo"]').trigger('click');
        expect(groups()).toHaveLength(2);
        await wrapper.get('.sw-form-design-editor__document-actions button').trigger('click');
        expect(save).toHaveBeenCalledWith(
            'draft',
            2,
            expect.objectContaining({
                rows: [[note], [field]],
                sections: [expect.objectContaining({ rowCount: 1 }), expect.objectContaining({ rowCount: 1 })],
            }),
        );
        wrapper.unmount();
    });

    it('resizes a desktop row in one undo step and saves its proportions', async () => {
        const pair = [{ ...field }, { ...field, key: 'currency', label: 'Currency' }];
        const { wrapper, save } = await createEditor([pair]);
        const divider = wrapper.get('[role="separator"]');
        await divider.trigger('keydown.right');
        expect(divider.attributes('aria-valuenow')).toBe('58');
        await wrapper.get('button[aria-label="sw-form-design.undo"]').trigger('click');
        expect(divider.attributes('aria-valuenow')).toBe('50');
        await wrapper.get('button[aria-label="sw-form-design.redo"]').trigger('click');
        await wrapper.get('.sw-form-design-editor__document-actions button').trigger('click');
        expect(save).toHaveBeenCalledWith('draft', 2, {
            name: 'Travel',
            rows: [
                [
                    { ...pair[0], width: 2 * (7 / 12) },
                    { ...pair[1], width: 2 - 2 * (7 / 12) },
                ],
            ],
        });
        wrapper.unmount();
    });

    it('saves a visibility condition using a registered boolean field as its source', async () => {
        const flag = { key: 'seal', label: 'Requires seal', kind: 'travel:flag', required: false };
        const { wrapper, save } = await createEditor([[{ ...field }], [flag]]);
        const settings = wrapper.get('.sw-form-design-editor__settings');
        await settings.get('select').setValue('seal');
        await settings.get('.choose-answer').trigger('click');
        await wrapper.get('.sw-form-design-editor__document-actions button').trigger('click');
        expect(save).toHaveBeenCalledWith('draft', 2, {
            name: 'Travel',
            rows: [[{ ...field, visibleWhen: { source: 'seal', equals: false } }], [flag]],
        });
        wrapper.unmount();
    });

    it('switches between boolean and choice sources and saves the selected option value', async () => {
        const purpose = {
            key: 'purpose',
            label: 'Purpose',
            kind: 'travel#purpose',
            required: true,
            settings: {
                choices: [
                    { value: 'work', label: 'Work' },
                    { value: 'other', label: 'Other reason' },
                ],
            },
        };
        const flag = { key: 'seal', label: 'Requires seal', kind: 'travel:flag', required: false };
        const { wrapper, save } = await createEditor([
            [{ ...field, visibleWhen: { source: 'seal', equals: false } }],
            [flag],
            [purpose],
        ]);
        const settings = wrapper.get('.sw-form-design-editor__settings');
        const source = settings.get('select[aria-label="sw-form-design.visibility.source"]');
        await source.setValue('purpose');
        const answer = wrapper.get<HTMLSelectElement>('select[aria-label="sw-form-design.visibility.answer"]');
        expect(answer.element.value).toBe('work');
        expect(answer.text()).toContain('Other reason');
        await answer.setValue('other');
        await wrapper.get('.sw-form-design-editor__document-actions button').trigger('click');
        expect(save).toHaveBeenCalledWith('draft', 2, {
            name: 'Travel',
            rows: [[{ ...field, visibleWhen: { source: 'purpose', equals: 'other' } }], [flag], [purpose]],
        });
        await source.setValue('seal');
        expect(settings.get('.choose-answer').attributes('data-answer')).toBe('true');
        await source.setValue('');
        expect(settings.find('.choose-answer').exists()).toBe(false);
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
