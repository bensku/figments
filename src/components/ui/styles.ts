/**
 * Classes shared by several UI components.
 */

export type ControlSize = 'sm' | 'md';

/**
 * Height, horizontal padding and text size of controls, so that buttons,
 * inputs and such line up when they are next to each other.
 */
export const CONTROL_SIZE: Record<ControlSize, string> = {
    sm: 'h-control-sm px-[calc(var(--spacing-control-x)*2/3)] text-xs',
    md: 'h-control-md px-control-x text-sm',
};

/**
 * Panel that floats on top of content: menus, popovers and such.
 */
export const FLOATING_PANEL =
    'bg-surface-raised rounded-container shadow-overlay border border-line';

/**
 * Row in a menu or a list of options, without its colors.
 */
export const MENU_ITEM =
    'w-full flex items-center gap-2 px-control-x py-row-y text-sm text-left rounded-inner transition-colors';
