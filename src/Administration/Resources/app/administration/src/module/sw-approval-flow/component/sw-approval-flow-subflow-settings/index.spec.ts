/** @sw-package framework */
import { flushPromises, shallowMount } from '@vue/test-utils';
import { defineComponent, type PropType } from 'vue';
import type Criteria from 'src/core/data/criteria.data';

const currentReleaseId = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const nextReleaseId = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const otherReleaseId = 'cccccccccccccccccccccccccccccccc';
const lastReleaseId = 'dddddddddddddddddddddddddddddddd';

const SelectStub = defineComponent({
    name: 'mt-select',
    template: '<div/>',
    props: {
        modelValue: String,
        disabled: Boolean,
        options: Array,
        searchFunction: {
            type: Function as PropType<
                (query: { searchTerm: string }) => Promise<{ value: string; disabled: boolean }[] | undefined>
            >,
            required: true,
        },
    },
    emits: ['update:modelValue', 'paginate'],
});

function release(id: string, businessType = 'payment:transfer', formSchemaRef = 'payment:transfer') {
    return {
        id,
        definition: { name: 'Financial review' },
        draftRevision: 3,
        createdAt: null,
        graphJson: JSON.stringify({
            meta: { name: 'Financial review', formSchemaRef },
            nodes: [{ type: 'core:start', config: { businessType } }],
        }),
    };
}

function searchResult(releases: ReturnType<typeof release>[], total = releases.length) {
    return Object.assign(releases, { total });
}

async function createWrapper(readOnly = false) {
    const repository = {
        get: jest.fn().mockResolvedValue(release(currentReleaseId)),
        search: jest
            .fn<Promise<ReturnType<typeof searchResult>>, [Criteria]>()
            .mockResolvedValue(searchResult([release(nextReleaseId)])),
    };
    const component = await wrapTestComponent('sw-approval-flow-subflow-settings', { sync: true });
    const wrapper = shallowMount(component, {
        props: {
            node: { type: 'core:subflow', config: { releaseId: currentReleaseId } },
            businessType: 'payment:transfer',
            formSchemaRef: 'payment:transfer',
            readOnly,
        },
        global: {
            provide: { repositoryFactory: { create: () => repository } },
            stubs: { 'mt-select': SelectStub },
        },
    });
    await flushPromises();

    return { wrapper, repository, picker: wrapper.getComponent(SelectStub) };
}

describe('approval subflow settings', () => {
    it('shows the fixed version even when it is outside the first page', async () => {
        const { picker, repository } = await createWrapper();
        expect(picker.props('modelValue')).toBe(currentReleaseId);
        expect(picker.props('options')).toEqual([
            expect.objectContaining({ value: currentReleaseId }),
            expect.objectContaining({ value: nextReleaseId }),
        ]);
        expect(repository.get).toHaveBeenCalledWith(currentReleaseId, Shopwell.Context.api, expect.anything());
    });

    it('emits the exact replacement release ID and clears the draft configuration on request', async () => {
        const { picker, wrapper } = await createWrapper();

        picker.vm.$emit('update:modelValue', nextReleaseId);
        picker.vm.$emit('update:modelValue', null);

        expect(wrapper.emitted('update:configuration')).toEqual([[{ releaseId: nextReleaseId }], [{}]]);
    });

    it('disables versions with a different business type or form reference', async () => {
        const { picker, repository, wrapper } = await createWrapper();
        repository.search.mockResolvedValue(
            searchResult([
                release(nextReleaseId, 'finance:expense'),
                release(otherReleaseId, 'payment:transfer', 'payment:legacy'),
            ]),
        );
        const options = await picker.props('searchFunction')({ searchTerm: 'Finance' });

        expect(options).toEqual([
            expect.objectContaining({ value: nextReleaseId, disabled: true }),
            expect.objectContaining({ value: otherReleaseId, disabled: true }),
        ]);
        picker.vm.$emit('update:modelValue', nextReleaseId);
        picker.vm.$emit('update:modelValue', otherReleaseId);
        expect(wrapper.emitted('update:configuration')).toBeUndefined();
    });

    it('appends subsequent pages to the current search and preserves the chosen release', async () => {
        const { picker, repository } = await createWrapper();
        repository.search.mockResolvedValueOnce(searchResult([release(nextReleaseId)], 51));
        const results = await picker.props('searchFunction')({ searchTerm: 'Financial' });
        repository.search.mockResolvedValueOnce(searchResult([release(otherReleaseId)], 26));

        picker.vm.$emit('paginate');
        await flushPromises();

        const criteria = repository.search.mock.lastCall?.[0].parse();
        expect(criteria).toMatchObject({ page: 2, term: 'Financial', associations: { definition: {} } });
        expect(results?.map((option) => option.value)).toEqual([nextReleaseId, otherReleaseId]);
        expect(picker.props('modelValue')).toBe(currentReleaseId);

        repository.search.mockResolvedValueOnce(searchResult([release(lastReleaseId)]));
        picker.vm.$emit('paginate');
        await flushPromises();

        expect(repository.search.mock.lastCall?.[0].getPage()).toBe(3);
        expect(results?.map((option) => option.value)).toEqual([nextReleaseId, otherReleaseId, lastReleaseId]);
    });

    it('keeps the selected version read-only for viewers', async () => {
        const { picker, wrapper } = await createWrapper(true);

        expect(picker.props()).toMatchObject({ disabled: true, modelValue: currentReleaseId });
        picker.vm.$emit('update:modelValue', null);
        expect(wrapper.emitted('update:configuration')).toBeUndefined();
    });
});
