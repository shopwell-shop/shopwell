/** @sw-package framework */

/** @public */
export class ApprovalInboxViews {
    private readonly views = new Set<string>();

    register(view: string): void {
        this.views.add(view);
    }

    participants(): string[] {
        return Array.from(this.views);
    }

    route(view: string) {
        return this.views.has(view)
            ? { name: 'sw.approval.flow.participant', params: { view } }
            : { name: `sw.approval.flow.${view}` };
    }
}

/** @private */
export const approvalInboxViews = new ApprovalInboxViews();
