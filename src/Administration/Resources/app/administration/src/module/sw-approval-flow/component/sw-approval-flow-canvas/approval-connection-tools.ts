/** @sw-package framework */
interface ConnectionAction {
    label: string;
    open: (id: string, anchor: SVGElement) => void;
}

function button(
    id: string,
    action: ConnectionAction,
    kind: 'insert' | 'edge-actions',
    position: { distance: number; offset: number },
) {
    const insert = kind === 'insert';
    const attribute = `data-approval-${kind}`;
    return {
        name: 'button',
        args: {
            ...position,
            markup: [
                {
                    tagName: 'g',
                    attrs: {
                        role: 'button',
                        tabindex: 0,
                        'aria-label': action.label,
                        'aria-expanded': 'false',
                        [attribute]: id,
                        cursor: 'pointer',
                    },
                    children: [
                        {
                            tagName: 'circle',
                            attrs: {
                                r: 12,
                                fill: 'var(--color-background-primary-default)',
                                stroke: insert
                                    ? 'var(--color-interaction-primary-default)'
                                    : 'var(--color-border-primary-default)',
                                strokeWidth: 1,
                            },
                        },
                        {
                            tagName: 'path',
                            attrs: {
                                d: insert ? 'M -5 0 H 5 M 0 -5 V 5' : 'M -5 0 h .01 M 0 0 h .01 M 5 0 h .01',
                                fill: 'none',
                                stroke: insert
                                    ? 'var(--color-interaction-primary-default)'
                                    : 'var(--color-icon-secondary-default)',
                                strokeWidth: insert ? 1.5 : 2.5,
                                strokeLinecap: 'round',
                                pointerEvents: 'none',
                            },
                        },
                    ],
                },
            ],
            onClick: ({ e }: { e: { target: SVGElement } }) => {
                const anchor = e.target.closest<SVGElement>(`[${attribute}]`);
                if (anchor) {
                    action.open(id, anchor);
                }
            },
        },
    };
}

/** Anchor controls to the real connection, including its arm before a shared join. @private */
export function connectionTools(id: string, distance = 0.5, insert?: ConnectionAction, more?: ConnectionAction) {
    const items = [];
    if (insert) {
        items.push(button(id, insert, 'insert', { distance, offset: 0 }));
    }
    if (more) {
        items.push(button(id, more, 'edge-actions', { distance, offset: insert ? -24 : 0 }));
    }
    return items.length ? { local: true, items } : undefined;
}
