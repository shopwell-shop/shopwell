/** @sw-package framework */
import type { PropType } from 'vue';
import template from './sw-approval-flow-node-picker.html.twig';
import './sw-approval-flow-node-picker.scss';

const SEARCH_THRESHOLD = 6;

/** @private */
export interface ApprovalNodePickerOption {
    value: string;
    label: string;
    icon: string;
    groupSnippet: string;
}

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    template,

    props: {
        options: {
            type: Array as PropType<ApprovalNodePickerOption[]>,
            required: true,
        },
        focusOnMount: { type: Boolean, default: false },
    },

    emits: ['select', 'close'],

    data() {
        return { searchTerm: '' };
    },

    computed: {
        groups() {
            const search = this.searchTerm.trim().toLocaleLowerCase();
            const groups = new Map<string, ApprovalNodePickerOption[]>();

            for (const option of this.options) {
                const label = option.label.toLocaleLowerCase();
                const group = this.$t(option.groupSnippet).toLocaleLowerCase();
                if (search && !label.includes(search) && !group.includes(search)) {
                    continue;
                }

                const options = groups.get(option.groupSnippet) ?? [];
                options.push(option);
                groups.set(option.groupSnippet, options);
            }

            return [...groups].map(([snippet, options]) => ({ snippet, options }));
        },

        showGroupHeadings(): boolean {
            return new Set(this.options.map((option) => option.groupSnippet)).size > 1;
        },

        showSearch(): boolean {
            return this.options.length > SEARCH_THRESHOLD;
        },
    },

    mounted() {
        if (this.focusOnMount) {
            const content = this.$refs.panel as HTMLElement;
            const target =
                content.querySelector<HTMLInputElement>('input') ??
                content.querySelector<HTMLButtonElement>('[data-node-option]');
            target?.focus();
        }
    },
});
