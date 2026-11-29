/** @sw-package framework */
import type { PropType } from 'vue';
import type { FormCatalog } from '../../service/form-design.api.service';
import template from './sw-form-design-control-palette.html.twig';
import './sw-form-design-control-palette.scss';

interface PaletteItem {
    kind: string;
    label: string;
    icon: string;
    illustration: string | null;
}

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-form-design-control-palette',
    template,
    props: {
        controls: { type: Object as PropType<FormCatalog['palette']>, required: true },
        allowDrag: { type: Boolean, required: true },
        disabled: { type: Boolean, default: false },
    },
    emits: ['select', 'drag-start'],
    data() {
        return {
            searchTerm: '',
            failedIllustrations: new Set<string>(),
        };
    },
    computed: {
        groups() {
            const term = this.searchTerm.trim().toLocaleLowerCase();
            const groups = new Map<string, PaletteItem[]>();
            const asset = Shopwell.Filter.getByName('asset');
            for (const [kind, control] of Object.entries(this.controls)) {
                const label = this.$t(control.snippet);
                if (!label.toLocaleLowerCase().includes(term)) {
                    continue;
                }

                const illustration = control.illustration ? asset(control.illustration) : null;
                const items = groups.get(control.groupSnippet) ?? [];
                items.push({ kind, label, icon: control.icon, illustration });
                groups.set(control.groupSnippet, items);
            }

            return Array.from(groups, ([snippet, items]) => ({ snippet, items }));
        },
    },
});
