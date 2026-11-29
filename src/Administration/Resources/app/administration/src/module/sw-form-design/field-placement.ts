/** @sw-package framework */
import type { FieldPlacement } from './form-layout';

/** @private */
export function fieldDropEdge(event: DragEvent, desktop: boolean, fieldCount: number): FieldPlacement['edge'] {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    let edge: FieldPlacement['edge'];
    if (desktop && fieldCount > 1) {
        edge = y < 0.5 ? 'before' : 'after';
    } else {
        edge = y < 0.5 ? 'above' : 'below';
    }
    if (desktop && y > 0.2 && y < 0.8) {
        if (x < 0.25) {
            edge = 'left';
        } else if (x > 0.75) {
            edge = 'right';
        }
    }
    return edge;
}

/** @private */
export function rowGapTarget(event: DragEvent): FieldPlacement | 'end' {
    const body = event.currentTarget as HTMLElement;
    const next = Array.from(body.querySelectorAll<HTMLElement>('[data-first-field]')).find(
        (row) => row.getBoundingClientRect().top > event.clientY,
    );
    const anchor = next?.dataset.firstField;
    return anchor ? { anchor, edge: 'above' } : 'end';
}
