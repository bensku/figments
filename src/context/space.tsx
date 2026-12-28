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
import { importProjectPersonas } from '@/tables/persona';
import { useOptionalProject } from './project';
import { useShareToken } from './share-token';

interface SpaceContextValue {
    /**
     * Project that the space is in.
     */
    projectId: string;
    spaceId: string | null;
    spaceDoc: Y.Doc | null;
    provider: HocuspocusProvider | null;
    readOnly: boolean;
    /**
     * Whether access to the space was denied, e.g. because it was deleted.
     */
    denied: boolean;
}

/**
 * Use SpaceProvider instead, unless there is no server to get the space from.
 */
export const SpaceContext = createContext<SpaceContextValue | null>(null);

interface SpaceProviderProps {
    spaceId: string | null;
    /**
     * Project that the space is in. Defaults to project of ProjectProvider;
     * required for spaces that were shared alone.
     */
    projectId?: string;
    children: ReactNode;
}

export function SpaceProvider({
    spaceId,
    projectId: projectIdProp,
    children,
}: SpaceProviderProps) {
    const project = useOptionalProject();
    const shareToken = useShareToken();
    const projectId = projectIdProp ?? project?.projectId;
    if (!projectId) {
        throw new Error('SpaceProvider needs a project');
    }
    const inProject = project?.projectId === projectId;
    // Project personas are imported to spaces when they are opened
    const projectDoc =
        inProject && project?.projectSynced ? project.projectDoc : null;

    const [spaceDoc, setSpaceDoc] = useState<Y.Doc | null>(null);
    const [provider, setProvider] = useState<HocuspocusProvider | null>(null);
    const [readOnly, setReadOnly] = useState(false);
    const [denied, setDenied] = useState(false);

    useEffect(() => {
        // Clear doc and provider while loading new space
        setSpaceDoc(null);
        setProvider(null);
        setReadOnly(false);
        setDenied(false);

        if (!spaceId) {
            return;
        }

        // Spaces in project wait for project, so that its personas are there
        if (inProject && !projectDoc) {
            return;
        }

        let writable = true;
        const connection = createHocuspocusConnection({
            name: `${projectId}/${spaceId}`,
            shareToken: shareToken ?? undefined,
            onSynced(doc) {
                if (projectDoc && writable) {
                    importProjectPersonas(projectDoc, doc);
                }
                setSpaceDoc(doc);
            },
            onAuthenticated(scope) {
                writable = scope !== 'readonly';
                setReadOnly(!writable);
            },
            onAuthFailed: () => setDenied(true),
        });

        setProvider(connection.provider);

        return () => connection.destroy();
    }, [spaceId, projectId, projectDoc, inProject, shareToken]);

    return (
        <SpaceContext.Provider
            value={{ projectId, spaceId, spaceDoc, provider, readOnly, denied }}
        >
            {children}
        </SpaceContext.Provider>
    );
}

export function useSpace() {
    const context = useContext(SpaceContext);
    if (!context) {
        throw new Error('useSpace must be used within a SpaceProvider');
    }
    return context;
}

export function useSpaceDoc() {
    const { spaceDoc } = useSpace();
    if (!spaceDoc) {
        throw new Error('Space doc not yet loaded');
    }
    return spaceDoc;
}
