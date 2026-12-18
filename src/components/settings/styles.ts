import { cn } from '@/utils/cn';

/**
 * Spacing shared by all settings views, so that headers, content and footers
 * line up across tabs.
 */
export const SPACING = {
    /** Header bar of a settings pane */
    HEADER: 'px-4 py-3',
    /** Footer/action bar of a settings pane */
    FOOTER: 'px-4 py-3',
    /** Main content padding */
    CONTENT: 'p-4',
    /** List/tab header padding */
    LIST_HEADER: 'px-4 pt-4 pb-2',
    /** Gap between items in a section */
    SECTION_GAP: 'space-y-3',
    /** Small gap */
    SECTION_GAP_SM: 'space-y-2',
    /** Gap between a field's label, control and description */
    FIELD_GAP: 'space-y-1',
} as const;

/**
 * Widths for inputs that sit inline next to their label.
 */
export const INPUT_WIDTHS = {
    NUMBER: 'w-20',
    SELECT: 'w-28',
} as const;

/**
 * Border, focus and placeholder classes of inputs, without padding or size.
 */
export const INPUT_BASE =
    'border border-gray-300 rounded-md placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500';

/**
 * Classes for text, number and textarea inputs.
 *
 * @param size md for full-width form fields, sm for inline controls
 */
export function inputClass(size: 'sm' | 'md', disabled?: boolean) {
    return cn(
        INPUT_BASE,
        size === 'sm' ? 'px-2 py-1 text-xs' : 'px-2.5 py-1.5 text-sm',
        disabled ? 'bg-gray-100 text-gray-500 cursor-not-allowed' : 'bg-white',
    );
}

/** Classes for checkboxes in multi-select lists */
export const CHECKBOX_CLASS =
    'w-3.5 h-3.5 shrink-0 text-blue-600 border-gray-300 rounded focus:ring-blue-500';

/** Classes for radio buttons */
export const RADIO_CLASS =
    'w-3.5 h-3.5 shrink-0 text-blue-600 border-gray-300 focus:ring-blue-500';
