import type { HocuspocusProvider } from '@hocuspocus/provider';
import {
    createContext,
    type ReactNode,
    useContext,
    useEffect,
    useState,
} from 'react';
import type * as Y from 'yjs';
import { createHocuspocusConnection } from '@/sync/hocuspocus';

interface UserContextValue {
    userId: string;
    displayName: string;
    /**
     * Id of user's default project, which always exists.
     */
    defaultProject: string;
    userDoc: Y.Doc | null;
    /**
     * Whether userDoc has been loaded from server.
     */
    userSynced: boolean;
    /**
     * Connection of userDoc, for sending messages to server.
     */
    userProvider: HocuspocusProvider | null;
}

const UserContext = createContext<UserContextValue | null>(null);

interface UserProviderProps {
    userId: string;
    displayName: string;
    defaultProject: string;
    children: ReactNode;
}

export function UserProvider({
    userId,
    displayName,
    defaultProject,
    children,
}: UserProviderProps) {
    const [userDoc, setUserDoc] = useState<Y.Doc | null>(null);
    const [userSynced, setUserSynced] = useState(false);
    const [userProvider, setUserProvider] = useState<HocuspocusProvider | null>(
        null,
    );

    useEffect(() => {
        setUserSynced(false);
        const connection = createHocuspocusConnection({
            name: `${userId}/config`,
            onSynced: () => setUserSynced(true),
        });
        setUserDoc(connection.doc);
        setUserProvider(connection.provider);

        return () => connection.destroy();
    }, [userId]);

    return (
        <UserContext.Provider
            value={{
                userId,
                displayName,
                defaultProject,
                userDoc,
                userSynced,
                userProvider,
            }}
        >
            {children}
        </UserContext.Provider>
    );
}

export function useUser() {
    const context = useContext(UserContext);
    if (!context) {
        throw new Error('useUser must be used within a UserProvider');
    }
    return context;
}

/**
 * Like useUser, but returns null instead of throwing when outside UserProvider.
 * Used by components that need to work both with and without authentication
 * (e.g. SpaceProvider in shared space contexts).
 */
export function useOptionalUser() {
    return useContext(UserContext);
}

export function useUserDoc() {
    const { userDoc } = useUser();
    if (!userDoc) {
        throw new Error('User doc not yet loaded');
    }
    return userDoc;
}
