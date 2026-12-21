import { useRow } from '@bensku/y-query-react';
import { useEffect } from 'react';
import type * as Y from 'yjs';
import { useUser } from '@/context/user';
import { UserSettingsTable } from '@/tables/user';
import { parseTheme, setDensity, setThemeChoice } from './appearance';

/**
 * Shows the UI in theme and density that are in user's settings, also when
 * they are changed elsewhere. Renders nothing.
 *
 * Until the settings have been loaded, what this device remembers is used.
 */
export function AppearanceSync() {
    const { userDoc } = useUser();
    return userDoc && <SettingsToAppearance userDoc={userDoc} />;
}

function SettingsToAppearance({ userDoc }: { userDoc: Y.Doc }) {
    const settings = useRow(userDoc, UserSettingsTable, 'settings', 'content');
    const theme = settings?.theme;
    const density = settings?.density;

    // Without settings, e.g. before they are loaded, nothing is changed
    useEffect(() => {
        if (theme !== undefined) {
            setThemeChoice(parseTheme(theme));
        }
    }, [theme]);
    useEffect(() => {
        if (density !== undefined) {
            setDensity(density);
        }
    }, [density]);

    return null;
}
