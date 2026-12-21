import { any } from '@bensku/y-query';
import { useQuery } from '@bensku/y-query-react';
import type * as Y from 'yjs';
import { NavItem } from '@/components/ui/nav-item';
import { useProject } from '@/context/project';
import { useSpace } from '@/context/space';
import { SpaceTable, spaceActiveAt } from '@/tables/project';
import { groupByDate } from '@/utils/date-groups';
import { ConversationView } from './conversation';
import { SharedHeader, SharedMessage } from './shared-space';

/**
 * Viewer for projects shared with a link: list of the project's spaces, and
 * the one that is open.
 */
export function SharedProject({ token }: { token: string }) {
    const { projectDoc, projectSynced, readOnly, denied } = useProject();

    if (denied) {
        return (
            <SharedMessage>
                This link doesn't work anymore. It may have been revoked.
            </SharedMessage>
        );
    }

    return (
        <div className="h-screen flex flex-col overflow-hidden">
            <SharedHeader label="Shared project" readOnly={readOnly} />
            <div className="flex-1 flex min-h-0">
                <nav
                    aria-label="Spaces"
                    className="w-64 shrink-0 overflow-y-auto border-r border-line bg-surface-sunken px-2 pb-2"
                >
                    {projectDoc && projectSynced ? (
                        <SharedSpaceList doc={projectDoc} token={token} />
                    ) : (
                        <p className="p-2 text-sm text-fg-subtle">Loading...</p>
                    )}
                </nav>
                <main className="flex-1 min-w-0">
                    <OpenSpace />
                </main>
            </div>
        </div>
    );
}

function SharedSpaceList({ doc, token }: { doc: Y.Doc; token: string }) {
    const { projectId } = useProject();
    const { spaceId: openSpace } = useSpace();
    const spaces = useQuery(doc, SpaceTable, () => any(), [], 'content');

    if (spaces.length === 0) {
        return <p className="p-2 text-sm text-fg-subtle italic">No spaces</p>;
    }
    return groupByDate(spaces, spaceActiveAt, new Date()).map((group) => (
        <section key={group.label}>
            <h2 className="px-control-x pt-4 pb-1 text-xs font-medium text-fg-muted">
                {group.label}
            </h2>
            <ul>
                {group.items.map((space) => {
                    const active = space.key === openSpace;
                    return (
                        <li key={space.key} className="mb-px">
                            <NavItem
                                href={`/shared/project/${projectId}/space/${space.key}?token=${encodeURIComponent(token)}`}
                                active={active}
                            >
                                {space.title || (
                                    <i className="opacity-70">Untitled space</i>
                                )}
                            </NavItem>
                        </li>
                    );
                })}
            </ul>
        </section>
    ));
}

function OpenSpace() {
    const { spaceId, spaceDoc, denied } = useSpace();
    if (!spaceId) {
        return <SharedMessage>Select a space to view it.</SharedMessage>;
    }
    if (denied) {
        return <SharedMessage>This space doesn't exist anymore.</SharedMessage>;
    }
    if (!spaceDoc) {
        return <SharedMessage>Loading...</SharedMessage>;
    }
    return (
        <ConversationView initialFocusedNode={null} onFocusChange={() => {}} />
    );
}
