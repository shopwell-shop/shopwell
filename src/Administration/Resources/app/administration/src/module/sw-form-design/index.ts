/** @sw-package framework */
import type { SubContainer } from 'src/global.types';
import { registerLineItems } from './line-items';
import { registerChoiceInputs } from './choice-controls';
import FormDesignApiService from './service/form-design.api.service';

declare global {
    interface ServiceContainer extends SubContainer<'service'> {
        formDesignApiService: FormDesignApiService;
    }
}

/** @private */
Shopwell.Service().register(
    'formDesignApiService',
    () => new FormDesignApiService(Shopwell.Application.getContainer('init').httpClient, Shopwell.Service('loginService')),
);

registerChoiceInputs(Shopwell.Service('formControlRegistry'));
registerLineItems(Shopwell.Service('formControlRegistry'));

Shopwell.Service('privileges').addPrivilegeMappingEntry({
    category: 'permissions',
    parent: null,
    key: 'form_design',
    roles: {
        viewer: { privileges: ['form_draft:read'], dependencies: [] },
        editor: { privileges: ['form_design:edit'], dependencies: ['form_design.viewer'] },
    },
});

Shopwell.Service('privileges').addPrivilegeMappingEntry({
    category: 'additional_permissions',
    parent: null,
    key: 'form_design',
    roles: {
        publisher: { privileges: ['form_design:publish'], dependencies: ['form_design.viewer'] },
    },
});

/** @private */
Shopwell.Component.register(
    'sw-form-design-line-items-totals',
    () => import('./component/sw-form-design-line-items-totals'),
);
/** @private */
Shopwell.Component.register('sw-form-design-line-items-input', () => import('./component/sw-form-design-line-items-input'));
/** @private */
Shopwell.Component.register(
    'sw-form-design-line-items-reader',
    () => import('./component/sw-form-design-line-items-reader'),
);
/** @private */
Shopwell.Component.register(
    'sw-form-design-line-items-preview',
    () => import('./component/sw-form-design-line-items-preview'),
);
/** @private */
Shopwell.Component.register(
    'sw-form-design-line-items-settings',
    () => import('./component/sw-form-design-line-items-settings'),
);
/** @private */
Shopwell.Component.register('sw-form-design-choice-preview', () => import('./component/sw-form-design-choice-preview'));
/** @private */
Shopwell.Component.register('sw-form-design-choice-settings', () => import('./component/sw-form-design-choice-settings'));
/** @private */
Shopwell.Component.register('sw-form-design-settings', () => import('./component/sw-form-design-settings'));
/** @private */
Shopwell.Component.register('sw-form-design-control-palette', () => import('./component/sw-form-design-control-palette'));
/** @private */
Shopwell.Component.register('sw-form-design-section', () => import('./component/sw-form-design-section'));
/** @private */
Shopwell.Component.register('sw-form-design-placement', () => import('./component/sw-form-design-placement'));
/** @private */
Shopwell.Component.register('sw-form-design-row-settings', () => import('./component/sw-form-design-row-settings'));
/** @private */
Shopwell.Component.register('sw-form-design-row', () => import('./component/sw-form-design-row'));
/** @private */
Shopwell.Component.register('sw-form-design-field', () => import('./component/sw-form-design-field'));
/** @private */
Shopwell.Component.register('sw-form-design-list', () => import('./page/sw-form-design-list'));
/** @private */
Shopwell.Component.register('sw-form-design-editor', () => import('./page/sw-form-design-editor'));

/** @private */
Shopwell.Module.register('sw-form-design', {
    type: 'core',
    name: 'form-design',
    title: 'sw-form-design.title',
    color: 'var(--sw-color-module-blue-default)',
    icon: 'regular-file-text',
    routes: {
        index: { component: 'sw-form-design-list', path: 'index', meta: { privilege: 'form_design.viewer' } },
        create: {
            component: 'sw-form-design-editor',
            path: 'create',
            meta: { privilege: 'form_design.editor', parentPath: 'sw.form.design.index' },
        },
        edit: {
            component: 'sw-form-design-editor',
            path: 'edit/:id',
            props: { default: true },
            meta: { privilege: 'form_design.viewer', parentPath: 'sw.form.design.index' },
        },
    },
    navigation: [{ id: 'sw-form-design', path: 'sw.form.design.index', privilege: 'form_design.viewer' }],
});
