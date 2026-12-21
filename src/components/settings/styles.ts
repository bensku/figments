/**
 * Spacing shared by all settings views, so that headers, content and footers
 * line up across tabs.
 */
export const SPACING = {
    /** Header bar of a settings pane */
    HEADER: 'px-panel py-3',
    /** Footer/action bar of a settings pane */
    FOOTER: 'px-panel py-3',
    /** Main content padding */
    CONTENT: 'p-panel',
    /** List/tab header padding */
    LIST_HEADER: 'px-panel pt-panel pb-2',
    /** Gap between items in a section */
    SECTION_GAP: 'space-y-stack',
    /** Small gap */
    SECTION_GAP_SM: 'space-y-2',
} as const;

/**
 * Widths for inputs that sit inline next to their label.
 */
export const INPUT_WIDTHS = {
    NUMBER: 'w-20',
    SELECT: 'w-28',
} as const;
