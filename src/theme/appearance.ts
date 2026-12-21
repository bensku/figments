import { useSyncExternalStore } from 'react';
import { registerThemeImages } from './images';

/**
 * Themes that user can choose from. Each has a file in themes/, and must
 * also be known by the script in index.html that applies the theme before
 * the app loads.
 */
export const THEMES = [
    { id: 'light', label: 'Light' },
    { id: 'dark', label: 'Dark' },
    { id: 'paper', label: 'Paper' },
    { id: 'glade', label: 'Glade' },
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];

/**
 * What user has chosen as their theme. System is light or dark theme,
 * depending on which one their device asks for.
 */
export type ThemeChoice = ThemeId | 'system';

/**
 * Densities that user can choose from; see density.css.
 */
export const DENSITIES = [
    { id: 'comfortable', label: 'Comfortable' },
    { id: 'compact', label: 'Compact' },
] as const;

export type Density = (typeof DENSITIES)[number]['id'];

// Choices are remembered on the device so that index.html inline script
// can apply likely correct theme immediately
// Otherwise, default theme would briefly appear on page load
const THEME_KEY = 'figments-theme';
const DENSITY_KEY = 'figments-density';

const DARK_QUERY = '(prefers-color-scheme: dark)';

function load(key: string): string | null {
    try {
        return localStorage.getItem(key);
    } catch {
        // Storage may be unavailable, e.g. when cookies are blocked
        return null;
    }
}

function save(key: string, value: string | null) {
    try {
        if (value === null) {
            localStorage.removeItem(key);
        } else {
            localStorage.setItem(key, value);
        }
    } catch {
        // Choice still applies until the page is closed
    }
}

// Current choices; kept here too, so that they work without storage
let themeChoice: ThemeChoice = parseTheme(load(THEME_KEY));
let density: Density = parseDensity(load(DENSITY_KEY));

/**
 * Gets the theme choice that a saved value stands for. Themes that don't
 * exist (anymore) are replaced with system.
 */
export function parseTheme(value: string | null | undefined): ThemeChoice {
    return THEMES.find((theme) => theme.id === value)?.id ?? 'system';
}

function parseDensity(value: string | null): Density {
    return DENSITIES.find((d) => d.id === value)?.id ?? 'comfortable';
}

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/**
 * Applies the current choices to the page, and tells components about them.
 */
function apply() {
    const root = document.documentElement;
    root.dataset.theme =
        themeChoice === 'system'
            ? window.matchMedia(DARK_QUERY).matches
                ? 'dark'
                : 'light'
            : themeChoice;
    root.dataset.density = density;
    for (const listener of listeners) {
        listener();
    }
}

/**
 * Changes theme of the page, and remembers it on this device. Choices of
 * users are kept in their settings, and get here with AppearanceSync;
 * change those instead when there is a user.
 */
export function setThemeChoice(choice: ThemeChoice) {
    themeChoice = choice;
    save(THEME_KEY, choice === 'system' ? null : choice);
    apply();
}

/**
 * Changes density of the page; see setThemeChoice.
 */
export function setDensity(value: Density) {
    density = value;
    save(DENSITY_KEY, value === 'comfortable' ? null : value);
    apply();
}

/**
 * Applies theme and density to the page, and keeps the theme up to date
 * when the device switches between light and dark. Also makes images of
 * themes available to them. Call once when the app starts.
 *
 * Choices made in other tabs get here through user's settings; see
 * AppearanceSync.
 */
export function watchAppearance() {
    registerThemeImages();
    apply();
    window.matchMedia(DARK_QUERY).addEventListener('change', apply);
}

export function useThemeChoice(): ThemeChoice {
    return useSyncExternalStore(subscribe, () => themeChoice);
}

export function useDensity(): Density {
    return useSyncExternalStore(subscribe, () => density);
}
