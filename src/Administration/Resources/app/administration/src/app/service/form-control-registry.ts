/** @sw-package framework */

/** @public */
export default class FormControlRegistry {
    private readonly readers = new Map<string, string>();

    registerReader(control: string, component: string): void {
        if (this.readers.has(control)) {
            throw new Error(`Form control reader already registered: ${control}`);
        }

        this.readers.set(control, component);
    }

    getReader(control: string): string | undefined {
        return this.readers.get(control);
    }
}
