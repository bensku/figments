import { useRow } from '@bensku/y-query-react';
import * as Y from 'yjs';
import { useOptionalUser } from '@/context/user';
import { UserSettingsTable } from '@/tables/user';

const DEFAULT_SETTINGS = UserSettingsTable.type.parse({ key: 'settings' });

// Stands in for user doc when there is none, since hooks can't be conditional
const EMPTY_DOC = new Y.Doc();

/**
 * Settings of current user, with defaults for those that the user has not
 * set. When there is no user doc (e.g. in spaces shared by others), the
 * defaults.
 */
export function useUserSettings() {
    const userDoc = useOptionalUser()?.userDoc ?? null;
    const settings = useRow(
        userDoc ?? EMPTY_DOC,
        UserSettingsTable,
        'settings',
        'content',
    );
    return userDoc && settings
        ? { ...DEFAULT_SETTINGS, ...settings }
        : DEFAULT_SETTINGS;
}
