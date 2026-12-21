import { getKey } from '@bensku/y-query';
import { useEffect, useState } from 'react';
import { Link, Redirect, useLocation, useRoute } from 'wouter';
import type { UserInfo } from './auth/user';
import { Home } from './components/home';
import { SharedProject } from './components/shared-project';
import { SharedSpace } from './components/shared-space';
import { Sidebar } from './components/sidebar';
import { Space } from './components/space';
import { InstanceProvider } from './context/instance';
import {
    getLastProject,
    ProjectProvider,
    setLastProject,
    useProject,
} from './context/project';
import { ShareTokenProvider } from './context/share-token';
import { SpaceProvider } from './context/space';
import { UIProvider } from './context/ui';
import { UserProvider, useUser } from './context/user';
import { ViewProvider } from './context/view';
import { ProjectTable } from './tables/user';
import './index.css';
import { AppearanceSync } from './theme/sync';

export const App = () => {
    const [, sharedProject] = useRoute('/shared/project/:projectId');
    const [, sharedProjectSpace] = useRoute(
        '/shared/project/:projectId/space/:spaceId',
    );
    const [, sharedSpace] = useRoute('/shared/space/:projectId/:spaceId');

    // Shared routes: no user authentication required
    const shared = sharedProjectSpace ?? sharedProject;
    if (shared) {
        return (
            <SharedProjectRoute
                projectId={shared.projectId}
                spaceId={sharedProjectSpace?.spaceId ?? null}
            />
        );
    }
    if (sharedSpace) {
        return (
            <SharedSpaceRoute
                projectId={sharedSpace.projectId}
                spaceId={sharedSpace.spaceId}
            />
        );
    }
    return <AuthenticatedApp />;
};

/**
 * Gets token of share link from the URL query parameter.
 */
function useLinkToken(): string | null {
    return new URLSearchParams(window.location.search).get('token');
}

function InvalidLink() {
    return (
        <div className="h-screen flex items-center justify-center text-fg-muted">
            Invalid share link: missing token
        </div>
    );
}

/**
 * Space shared with a link: renders a minimal view without user
 * authentication.
 */
function SharedSpaceRoute({
    projectId,
    spaceId,
}: {
    projectId: string;
    spaceId: string;
}) {
    const token = useLinkToken();
    if (!token) {
        return <InvalidLink />;
    }
    return (
        <ShareTokenProvider shareToken={`${projectId}.${spaceId}.${token}`}>
            <ViewProvider>
                <div className="h-screen flex flex-col overflow-hidden">
                    <SpaceProvider spaceId={spaceId} projectId={projectId}>
                        <SharedSpace
                            initialFocusedNode={null}
                            onFocusChange={() => {}}
                        />
                    </SpaceProvider>
                </div>
            </ViewProvider>
        </ShareTokenProvider>
    );
}

/**
 * Project shared with a link: list of its spaces, and the open one.
 */
function SharedProjectRoute({
    projectId,
    spaceId,
}: {
    projectId: string;
    spaceId: string | null;
}) {
    const token = useLinkToken();
    if (!token) {
        return <InvalidLink />;
    }
    return (
        <ShareTokenProvider shareToken={`${projectId}.${token}`}>
            <ViewProvider>
                <ProjectProvider projectId={projectId}>
                    <SpaceProvider spaceId={spaceId}>
                        <SharedProject token={token} />
                    </SpaceProvider>
                </ProjectProvider>
            </ViewProvider>
        </ShareTokenProvider>
    );
}

/**
 * The main authenticated application - requires user login.
 */
function AuthenticatedApp() {
    const [user, setUser] = useState<UserInfo | null>(null);

    useEffect(() => {
        fetch('/api/user', { redirect: 'manual' })
            .then((res) => {
                // Reload on redirect (proxy login) or auth errors
                if (
                    res.type === 'opaqueredirect' ||
                    res.status === 401 ||
                    res.status === 403
                ) {
                    location.reload();
                    return;
                }
                if (!res.ok) throw new Error('Failed to fetch user');
                return res.json();
            })
            .then((data) => data && setUser(data))
            .catch(console.error);
    }, []);

    if (!user) {
        return (
            <div className="h-screen flex items-center justify-center text-fg-subtle">
                Loading...
            </div>
        );
    }

    return (
        <InstanceProvider>
            <UIProvider>
                <UserProvider
                    userId={user.id}
                    displayName={user.displayName}
                    defaultProject={user.defaultProject}
                >
                    <AppearanceSync />
                    <ViewProvider>
                        <div className="h-screen flex overflow-hidden">
                            <ProjectRoutes />
                        </div>
                    </ViewProvider>
                </UserProvider>
            </UIProvider>
        </InstanceProvider>
    );
}

/**
 * Routes within a project. They are matched here instead of with a Switch,
 * so that moving between them keeps the project open.
 */
function ProjectRoutes() {
    const [, node] = useRoute('/p/:projectId/space/:spaceId/node/:nodeId');
    const [, space] = useRoute('/p/:projectId/space/:spaceId');
    const [, project] = useRoute('/p/:projectId');
    const projectId = (node ?? space ?? project)?.projectId;
    if (!projectId) {
        return <OpenLastProject />;
    }
    return (
        <ProjectProvider projectId={projectId}>
            <SpaceRoute
                spaceId={(node ?? space)?.spaceId ?? null}
                nodeId={node?.nodeId ?? null}
            />
        </ProjectProvider>
    );
}

/**
 * Opens project that was last open on this device, if user still has it.
 * Otherwise, opens user's default project.
 */
function OpenLastProject() {
    const { userDoc, userSynced, defaultProject } = useUser();
    if (!userDoc || !userSynced) {
        return (
            <div className="flex-1 flex items-center justify-center text-fg-subtle">
                Loading...
            </div>
        );
    }
    const last = getLastProject();
    const projectId =
        last && getKey(userDoc, ProjectTable, last) ? last : defaultProject;
    return <Redirect to={`/p/${projectId}`} replace />;
}

function SpaceRoute({
    spaceId,
    nodeId,
}: {
    spaceId: string | null;
    nodeId: string | null;
}) {
    const [, navigate] = useLocation();
    const { projectId, projectSynced, denied } = useProject();

    useEffect(() => {
        if (projectSynced) {
            setLastProject(projectId);
        }
    }, [projectId, projectSynced]);

    const handleFocusNode = (newNodeId: string | null) => {
        if (!spaceId) return;
        const spacePath = `/p/${projectId}/space/${spaceId}`;
        navigate(newNodeId ? `${spacePath}/node/${newNodeId}` : spacePath, {
            replace: true,
        });
    };

    return (
        <SpaceProvider spaceId={spaceId}>
            <Sidebar openSpace={spaceId ?? ''} />
            <main className="flex-1 h-full overflow-hidden">
                {denied ? (
                    <ProjectDenied />
                ) : spaceId ? (
                    <Space
                        initialFocusedNode={nodeId}
                        onFocusChange={handleFocusNode}
                    />
                ) : (
                    <Home />
                )}
            </main>
        </SpaceProvider>
    );
}

function ProjectDenied() {
    const { defaultProject } = useUser();
    return (
        <div className="h-full flex flex-col items-center justify-center gap-3 text-fg-muted">
            <p>This project doesn't exist, or you don't have access to it.</p>
            <Link
                href={`/p/${defaultProject}`}
                className="text-sm text-link hover:underline"
            >
                Open your default project
            </Link>
        </div>
    );
}

export default App;
