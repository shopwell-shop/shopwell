/** @sw-package framework */
import template from './sw-form-design-section.html.twig';
import './sw-form-design-section.scss';

/** @private */
export default Shopwell.Component.wrapComponentConfig({
    name: 'sw-form-design-section',
    template,
    props: {
        title: { type: String, required: true },
        editable: { type: Boolean, required: true },
        autoRename: { type: Boolean, default: false },
        first: { type: Boolean, required: true },
        last: { type: Boolean, required: true },
    },
    emits: [
        'editing',
        'rename',
        'move',
        'dissolve',
        'drag-section',
    ],
    data() {
        return { editing: false, name: '' };
    },
    mounted() {
        if (this.autoRename) {
            this.rename();
        }
    },
    methods: {
        rename() {
            this.name = this.title;
            this.editing = true;
            this.$emit('editing');
            void this.$nextTick(() => (this.$el as HTMLElement).querySelector('input')?.select());
        },
        finish() {
            if (this.editing) {
                this.editing = false;
                this.$emit('rename', this.name);
            }
        },
    },
});
