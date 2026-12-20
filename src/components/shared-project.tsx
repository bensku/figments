import { any } from '@bensku/y-query';
import { useQuery } from '@bensku/y-query-react';
import { Link } from 'wouter';
import type * as Y from 'yjs';
import { useProject } from '@/context/project';
import { useSpace } from '@/context/space';
import { SpaceTable, spaceActiveAt } from '@/tables/project';
import { cn } from '@/utils/cn';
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
                    className="w-64 shrink-0 overflow-y-auto border-r border-gray-200 bg-gray-50 px-2 pb-2"
                >
                    {projectDoc && projectSynced ? (
                        <SharedSpaceList doc={projectDoc} token={token} />
                    ) : (
                        <p className="p-2 text-sm text-gray-400">Loading...</p>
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
        return <p className="p-2 text-sm text-gray-400 italic">No spaces</p>;
    }
    return groupByDate(spaces, spaceActiveAt, new Date()).map((group) => (
        <section key={group.label}>
            <h2 className="px-3 pt-4 pb-1 text-xs font-medium text-gray-500">
                {group.label}
            </h2>
            <ul>
                {group.items.map((space) => {
                    const active = space.key === openSpace;
                    return (
                        <li key={space.key} className="mb-px">
                            <Link
                                href={`/shared/project/${projectId}/space/${space.key}?token=${encodeURIComponent(token)}`}
                                aria-current={active ? 'page' : undefined}
                                className={cn(
                                    'block truncate px-3 py-1.5 rounded-lg text-sm transition-colors',
                                    active
                                        ? 'bg-blue-100 text-blue-800 font-medium'
                                        : 'text-gray-700 hover:bg-gray-100',
                                    !space.title && 'italic text-gray-500',
                                )}
                            >
                                {space.title || 'Untitled space'}
                            </Link>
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
