/** @sw-package framework */
import { computed, ref, type Ref } from 'vue';
import { sectionRows } from 'src/app/service/form-sections';
import { withSections } from './design-sections';
import type { FormDesign } from './form-layout';

/** @private */
export default function useDesignSections(design: Ref<FormDesign | null>, remember: () => void) {
    const sections = computed(() => (design.value ? sectionRows(design.value.rows, design.value.sections) : []));
    const newSectionId = ref<string | null>(null);

    function updateSections(next: typeof sections.value) {
        if (design.value) {
            design.value = withSections(design.value, next);
            remember();
        }
    }

    function createSection(id: string, title: string) {
        const current = design.value?.sections?.length ? sections.value : [];
        const rows = current.length ? [] : (design.value?.rows ?? []);
        updateSections([...current, { id, title, rows }]);
        newSectionId.value = id;
    }

    function renameSection(id: string, title: string) {
        const section = design.value?.sections?.find((item) => item.id === id);
        const name = title.trim();
        if (section && name && name !== section.title) {
            section.title = name;
            remember();
        }
    }

    function moveSection(id: string, target: number) {
        const next = [...sections.value];
        const index = next.findIndex((section) => section.id === id);
        if (index < 0 || index === target || !next[target]) {
            return;
        }
        const [section] = next.splice(index, 1);
        next.splice(target, 0, section);
        updateSections(next);
    }

    function dissolveSection(index: number) {
        const next = [...sections.value];
        const [section] = next.splice(index, 1);
        if (!next.length) {
            updateSections([{ id: '', title: '', rows: section.rows }]);
            return;
        }
        const neighbor = Math.max(0, index - 1);
        const rows = index === 0 ? [...section.rows, ...next[neighbor].rows] : [...next[neighbor].rows, ...section.rows];
        next[neighbor] = { ...next[neighbor], rows };
        updateSections(next);
    }

    return {
        sections,
        newSectionId,
        ...useSectionReorder(moveSection),
        createSection,
        renameSection,
        moveSection,
        dissolveSection,
    };
}

function useSectionReorder(moveSection: (id: string, index: number) => void) {
    const draggingSection = ref<string | null>(null);
    const overSection = ref<string | null>(null);

    function startSectionDrag(event: DragEvent, id: string) {
        if (event.dataTransfer) {
            draggingSection.value = id;
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('application/x-shopwell-form-section', id);
        }
    }

    function previewSection(event: DragEvent, id: string) {
        if (draggingSection.value) {
            event.preventDefault();
            overSection.value = id;
        }
    }

    function endSectionDrag() {
        draggingSection.value = null;
        overSection.value = null;
    }

    function dropSection(event: DragEvent, index: number) {
        if (draggingSection.value) {
            event.preventDefault();
            event.stopPropagation();
            moveSection(draggingSection.value, index);
            endSectionDrag();
        }
    }

    return { draggingSection, overSection, startSectionDrag, previewSection, endSectionDrag, dropSection };
}
