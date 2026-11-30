export default class ProductListing extends ShopwellComponent {

    static options = {
        contentUrl: null,
        pageParamName: 'p',
        sortingParamName: 'order',
    };

    init() {
        this.activeParams = {};

        this.domParser = new DOMParser();

        // Create the debounced load function.
        this.debouncedLoad = this.debounce(async () => {
            this.el.classList.add('is--loading');

            // contentUrl (Twig path()) already carries the base path and elementId; add the runtime params.
            const url = new URL(this.options.contentUrl, window.location.origin);
            const params = new URLSearchParams(this.activeParams);
            params.forEach((value, key) => url.searchParams.set(key, value));

            const response = await fetch(url);
            const html = await response.text();
            if (params.toString() !== new URLSearchParams(this.activeParams).toString()) {
                return;
            }

            const fresh = this.domParser
                .parseFromString(html, 'text/html')
                .querySelector(`[data-element-id="${this.el.dataset.elementId}"]`);

            // Replacing the element re-initializes it; the component system rebinds on the fresh node.
            if (fresh) {
                const layoutSwitchFocused = this.el.contains(document.activeElement)
                    && document.activeElement.matches('.sw-product-layout-switch [data-layout]');
                this.el.replaceWith(fresh);
                if (layoutSwitchFocused) {
                    fresh.querySelector('.sw-product-layout-switch [data-layout].is--active')?.focus();
                }
            } else {
                this.el.classList.remove('is--loading');
            }
        }, 200);

        this.onFilterChange = this.handleFilterChange.bind(this);
        this.onPageChange = this.handlePageChange.bind(this);
        this.onLayoutChange = this.handleLayoutChange.bind(this);
        this.onSortingChange = this.handleSortingChange.bind(this);
        this.onFilterRemove = this.handleFilterRemove.bind(this);

        this.getStateFromUrl();
        this.registerEvents();
    }

    registerEvents() {
        Shopwell.on('Filter:Change', this.onFilterChange);
        Shopwell.on('Pagination:Change', this.onPageChange);
        Shopwell.on('LayoutSwitch:Change', this.onLayoutChange);
        Shopwell.on('FilterSorting:Change', this.onSortingChange);
        Shopwell.on('Filter:Remove', this.onFilterRemove);
    }

    handleFilterChange({ paramName, value, activeOptions, removedOptions }) {

        if (activeOptions || removedOptions) {
            const currentOptions = this.activeParams[paramName] ? this.activeParams[paramName].split('|') : [];

            // Multiselect Filter - Remove options.
            if (removedOptions && removedOptions.length > 0) {
                for (const option of removedOptions) {
                    if (currentOptions.includes(option)) {
                        currentOptions.splice(currentOptions.indexOf(option), 1);
                    }
                }
            }

            // Multiselect Filter - Add options.
            if (activeOptions && activeOptions.length > 0) {
                for (const option of activeOptions) {
                    if (!currentOptions.includes(option)) {
                        currentOptions.push(option);
                    }
                }
            }

            value = currentOptions.join('|');
        }

        // Delete the filter parameter if it is empty.
        if (value === null ||
            value === undefined ||
            value === '' ||
            value === false ||
            value.length === 0) {
            delete this.activeParams[paramName];
        } else {
            this.activeParams[paramName] = value;
        }

        // If the filter result changes, reset the page to 1.
        this.activeParams[this.options.pageParamName] = 1;

        this.updateHistory();
        this.loadListing();
    }

    handleFilterRemove({ paramName, option }) {
        let filter = this.activeParams[paramName];

        if (!filter) {
            return;
        }

        if (option) {
            filter = filter.split('|').filter(item => item !== option);
            filter = filter.join('|');

            if (filter.length === 0) {
                delete this.activeParams[paramName];
            } else {
                this.activeParams[paramName] = filter;
            }
        } else {
            delete this.activeParams[paramName];
        }

        this.updateHistory();
        this.loadListing();
    }

    handlePageChange(page) {
        this.activeParams[this.options.pageParamName] = page;
        this.updateHistory();
        this.loadListing();
    }

    handleLayoutChange(name, layout) {
        this.activeParams[name] = layout;
        this.updateHistory();
        this.loadListing();
    }

    handleSortingChange(sorting) {
        this.activeParams[this.options.sortingParamName] = sorting;
        this.updateHistory();
        this.loadListing();
    }

    getStateFromUrl() {
        const urlParams = new URLSearchParams(window.location.search);
        const params = Object.fromEntries(urlParams.entries());
        this.activeParams = params;
    }

    updateHistory() {
        const url = new URL(window.location);
        const query = new URLSearchParams(this.activeParams).toString();

        history.pushState(null, '', `${url.pathname}?${query}`);
    }

    loadListing() {
        this.debouncedLoad();
    }

    destroy() {
        Shopwell.off('Filter:Change', this.onFilterChange);
        Shopwell.off('Pagination:Change', this.onPageChange);
        Shopwell.off('LayoutSwitch:Change', this.onLayoutChange);
        Shopwell.off('FilterSorting:Change', this.onSortingChange);
        Shopwell.off('Filter:Remove', this.onFilterRemove);
    }
}
