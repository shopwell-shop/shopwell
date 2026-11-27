/** @sw-package framework */
Shopwell.Service('privileges').addPrivilegeMappingEntry({
    category: 'permissions',
    parent: null,
    key: 'approval_flow',
    roles: {
        viewer: { privileges: ['approval_flow:access'], dependencies: [] },
        creator: { privileges: ['approval_flow:submit'], dependencies: ['approval_flow.viewer'] },
        editor: { privileges: ['approval_flow_task:decide'], dependencies: ['approval_flow.viewer'] },
    },
});

Shopwell.Service('privileges').addPrivilegeMappingEntry({
    category: 'permissions',
    parent: null,
    key: 'approval_flow_definition',
    roles: {
        viewer: {
            privileges: ['approval_flow_definition:read', 'approval_flow_draft:read', 'approval_flow_release:read'],
            dependencies: [],
        },
        editor: {
            privileges: [
                'approval_flow_draft:update',
                'user:read',
                'acl_role:read',
                'app:read',
            ],
            dependencies: ['approval_flow_definition.viewer'],
        },
        creator: {
            privileges: ['approval_flow_definition:create', 'approval_flow_draft:create'],
            dependencies: ['approval_flow_definition.editor'],
        },
    },
});

Shopwell.Service('privileges').addPrivilegeMappingEntry({
    category: 'additional_permissions',
    parent: null,
    key: 'approval_flow_definition',
    roles: {
        publisher: {
            privileges: ['approval_flow_release:create'],
            dependencies: ['approval_flow_definition.viewer'],
        },
        activator: {
            privileges: [
                'approval_flow_binding:activate',
                'approval_flow_binding:create',
                'approval_flow_binding:read',
                'approval_flow_binding_head:read',
            ],
            dependencies: ['approval_flow_definition.viewer'],
        },
    },
});

/** @private */
export {};
