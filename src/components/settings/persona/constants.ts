import type { PaletteColor } from '@/utils/colors';
import type { PersonaSource } from './persona-card';

/**
 * Colors of badges that tell where a preset comes from. Instance presets
 * are there by default, so their badges are left without a color.
 */
export const sourceBadgeColors: Record<
    PersonaSource,
    PaletteColor | undefined
> = {
    instance: undefined,
    project: 6,
    space: 7,
};

export const sourceLabels: Record<PersonaSource, string> = {
    instance: 'Instance',
    project: 'Project',
    space: 'Space',
};
