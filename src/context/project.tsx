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
import { useShareToken } from './share-token';

interface ProjectContextValue {
    projectId: string;
    /**
     * Project's personas and list of spaces.
     */
    projectDoc: Y.Doc | null;
    /**
     * Connection of projectDoc, for sending messages to server.
     */
    projectProvider: HocuspocusProvider | null;
    /**
     * Whether projectDoc has been loaded from server.
     */
    projectSynced: boolean;
    /**
     * Whether projectDoc can't be changed, e.g. because project was shared
     * with a read-only link.
     */
    readOnly: boolean;
    /**
     * Whether access to the project was denied, e.g. because it was deleted.
     */
    denied: boolean;
}

const ProjectContext = createContext<ProjectContextValue | null>(null);

interface ProjectProviderProps {
    projectId: string;
    children: ReactNode;
}

export function ProjectProvider({ projectId, children }: ProjectProviderProps) {
    const shareToken = useShareToken();
    const [projectDoc, setProjectDoc] = useState<Y.Doc | null>(null);
    const [projectProvider, setProjectProvider] =
        useState<HocuspocusProvider | null>(null);
    const [projectSynced, setProjectSynced] = useState(false);
    const [readOnly, setReadOnly] = useState(false);
    const [denied, setDenied] = useState(false);

    useEffect(() => {
        setProjectSynced(false);
        setReadOnly(false);
        setDenied(false);

        const connection = createHocuspocusConnection({
            name: `${projectId}/project`,
            shareToken: shareToken ?? undefined,
            onSynced: () => setProjectSynced(true),
            onAuthenticated: (scope) => setReadOnly(scope === 'readonly'),
            // Project may not exist (anymore); that's no reason to reload
            onAuthFailed: () => setDenied(true),
        });
        setProjectDoc(connection.doc);
        setProjectProvider(connection.provider);

        return () => connection.destroy();
    }, [projectId, shareToken]);

    return (
        <ProjectContext.Provider
            value={{
                projectId,
                projectDoc,
                projectProvider,
                projectSynced,
                readOnly,
                denied,
            }}
        >
            {children}
        </ProjectContext.Provider>
    );
}

export function useProject() {
    const context = useContext(ProjectContext);
    if (!context) {
        throw new Error('useProject must be used within a ProjectProvider');
    }
    return context;
}

/**
 * Like useProject, but returns null instead of throwing outside of
 * ProjectProvider, e.g. when viewing a space shared with a link.
 */
export function useOptionalProject() {
    return useContext(ProjectContext);
}

/**
 * Remembers which project was last opened on this device, so that it can be
 * opened again.
 */
const LAST_PROJECT_KEY = 'figments:lastProject';

export function getLastProject(): string | null {
    try {
        return localStorage.getItem(LAST_PROJECT_KEY);
    } catch {
        return null;
    }
}

export function setLastProject(projectId: string) {
    try {
        localStorage.setItem(LAST_PROJECT_KEY, projectId);
    } catch {
        // Not remembering is fine
    }
}
