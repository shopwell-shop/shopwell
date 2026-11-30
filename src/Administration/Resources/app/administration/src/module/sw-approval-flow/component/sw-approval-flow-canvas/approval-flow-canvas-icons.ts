/** @sw-package framework */
import type { Graph } from '@antv/x6';
import MtIcon from '@shopwell-ag/meteor-component-library/dist/esm/MtIcon';
import { h, render } from 'vue';

declare const __METEOR_ICON_NAMES__: string[];

const meteorIcons = new Set(typeof __METEOR_ICON_NAMES__ === 'undefined' ? [] : __METEOR_ICON_NAMES__);
const ICON_ATTRIBUTE = 'data-approval-node-icon';

/** @private */
export const canvasIconMarkup = {
    tagName: 'foreignObject',
    selector: 'symbol',
    children: [
        {
            tagName: 'div',
            ns: 'http://www.w3.org/1999/xhtml',
            selector: 'icon',
            className: 'sw-approval-flow-designer__node-icon',
        },
    ],
};

/** @private */
export function renderCanvasIcons(canvas: Graph, viewport: HTMLElement): () => void {
    const mounted = new Set<HTMLElement>();

    function pruneIcons(): void {
        for (const host of mounted) {
            if (!viewport.contains(host)) {
                render(null, host);
                mounted.delete(host);
            }
        }
    }

    function mountIcons(): void {
        pruneIcons();
        viewport.querySelectorAll<HTMLElement>(`[${ICON_ATTRIBUTE}]`).forEach((host) => {
            if (mounted.has(host)) {
                return;
            }

            const icon = host.getAttribute(ICON_ATTRIBUTE);
            const name = icon && meteorIcons.has(icon) ? icon : 'regular-square';
            render(h(MtIcon, { name, decorative: true, size: '100%', color: 'currentColor' }), host);
            mounted.add(host);
        });
    }

    canvas.on('model:reseted', pruneIcons);
    canvas.on('render:done', mountIcons);

    return () => {
        canvas.off('model:reseted', pruneIcons);
        canvas.off('render:done', mountIcons);
        for (const host of mounted) {
            render(null, host);
        }
        mounted.clear();
    };
}
