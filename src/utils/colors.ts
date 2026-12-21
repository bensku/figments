import type { CSSProperties } from 'react';

/**
 * Color of the theme's palette: one of those that anything may use, or the
 * one that is for the user's own messages.
 */
export type PaletteColor = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 'user';

/**
 * How many colors the palette has for anything to use.
 */
const PALETTE_SIZE = 8;

/**
 * Style that sets what the tint colors (bg-tint-solid, bg-tint-soft,
 * text-tint-fg and such) are on an element and its content. The colors
 * themselves come from the theme.
 */
export function tint(color: PaletteColor): CSSProperties {
    return { '--tint': `var(--palette-${color})` } as CSSProperties;
}

/**
 * Picks a palette color for a persona, always the same one.
 */
function personaColor(persona: string): PaletteColor {
    let hash = 0;
    for (let i = 0; i < persona.length; i++) {
        hash = persona.charCodeAt(i) + ((hash << 5) - hash);
    }
    return ((Math.abs(hash) % PALETTE_SIZE) + 1) as PaletteColor;
}

/**
 * Style that tints an element and its content with color of the author of
 * a message.
 * @param isUser Whether the author is the user, who has their own color.
 * @param author Id of the persona who is the author otherwise.
 */
export function authorColor(isUser: boolean, author?: string): CSSProperties {
    return tint(isUser ? 'user' : personaColor(author || 'default'));
}
