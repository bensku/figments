import { any, type Row } from '@bensku/y-query';
import { useQuery, useRow } from '@bensku/y-query-react';
import { GitBranch, Plus, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import type * as Y from 'yjs';
import { projectName } from '@/components/project-switcher';
import {
    RenameInput,
    SpaceActionsMenu,
    useSpaceActions,
} from '@/components/space-actions';
import { useProject } from '@/context/project';
import { useUser } from '@/context/user';
import { useCreateSpace } from '@/hooks/useCreateSpace';
import { isDigestStale, SpaceTable, spaceActiveAt } from '@/tables/project';
import { ProjectTable } from '@/tables/user';
import { apiRequest } from '@/utils/api';
import { cn } from '@/utils/cn';
import { formatTimeAgo, groupByDate } from '@/utils/date-groups';

type SpaceRow = Row<typeof SpaceTable>;

/**
 * How many threads to show on a card. The rest are only counted.
 */
const CARD_THREADS = 3;

/**
 * Home page for browsing all spaces of project.
 */
export function Home() {
    const { userDoc } = useUser();
    const { projectDoc, projectSynced } = useProject();
    if (!projectDoc || !projectSynced || !userDoc) {
        return (
            <div className="h-full flex items-center justify-center text-gray-400">
                Loading...
            </div>
        );
    }
    return <SpaceBrowser doc={projectDoc} userDoc={userDoc} />;
}

function matchesFilter(space: SpaceRow, filter: string) {
    const texts = [
        space.title,
        space.digest?.gist,
        ...(space.digest?.threads.flatMap((thread) => [
            thread.title,
            thread.summary,
        ]) ?? []),
    ];
    return texts.some((text) => text?.toLowerCase().includes(filter));
}

function SpaceBrowser({ doc, userDoc }: { doc: Y.Doc; userDoc: Y.Doc }) {
    const { projectId } = useProject();
    const { defaultProject } = useUser();
    // Name is in user's list of projects
    const project = useRow(userDoc, ProjectTable, projectId, 'content');
    const spaces = useQuery(doc, SpaceTable, () => any(), [], 'content');
    const createSpace = useCreateSpace();
    const actions = useSpaceActions(doc);
    const [filter, setFilter] = useState('');

    const now = new Date();
    const normalizedFilter = filter.trim().toLowerCase();
    const shown = normalizedFilter
        ? spaces.filter((space) => matchesFilter(space, normalizedFilter))
        : spaces;

    return (
        <div className="h-full overflow-y-auto bg-white">
            <div className="max-w-5xl mx-auto px-6 lg:px-8 py-10">
                <div className="flex flex-wrap items-end gap-3 mb-2">
                    <div className="mr-auto min-w-0">
                        {/* Confirms which project is open, e.g. after switching */}
                        <p className="text-sm font-medium text-gray-500 truncate">
                            {projectName(
                                projectId,
                                project?.name,
                                defaultProject,
                            )}
                        </p>
                        <h1 className="text-2xl font-semibold text-gray-900">
                            Home
                        </h1>
                    </div>
                    {spaces.length > 0 && (
                        <label className="relative">
                            <span className="sr-only">Filter spaces</span>
                            <Search
                                className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none"
                                aria-hidden="true"
                            />
                            <input
                                type="search"
                                value={filter}
                                onChange={(e) => setFilter(e.target.value)}
                                placeholder="Filter spaces"
                                className="w-56 pl-8 pr-3 py-1.5 text-sm rounded-lg border border-gray-200 focus:border-blue-500 focus:outline-none"
                            />
                        </label>
                    )}
                    <button
                        type="button"
                        onClick={createSpace}
                        disabled={!createSpace}
                        className="px-3 py-1.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg flex items-center gap-1.5 transition-colors"
                    >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                        New Space
                    </button>
                </div>

                {spaces.length === 0 ? (
                    <p className="py-16 text-center text-gray-400">
                        No spaces yet. Create one to get started.
                    </p>
                ) : shown.length === 0 ? (
                    <p className="py-16 text-center text-gray-400">
                        No spaces match “{filter.trim()}”.
                    </p>
                ) : (
                    groupByDate(shown, spaceActiveAt, now).map((group) => (
                        <section key={group.label}>
                            <h2 className="mt-8 mb-3 text-sm font-medium text-gray-500">
                                {group.label}
                            </h2>
                            <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                                {group.items.map((space) => (
                                    <li key={space.key}>
                                        <SpaceCard
                                            projectId={projectId}
                                            space={space}
                                            now={now}
                                            renaming={
                                                actions.renamingId === space.key
                                            }
                                            onStartRename={() =>
                                                actions.startRename(space)
                                            }
                                            onRename={(title) =>
                                                actions.rename(space, title)
                                            }
                                            onDelete={() =>
                                                actions.requestDelete(space)
                                            }
                                        />
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ))
                )}
            </div>
            {actions.deleteDialog}
        </div>
    );
}

/**
 * Digest refreshes requested during this page load, so that each stale
 * digest is requested only once.
 */
const requestedDigests = new Set<string>();

/**
 * Asks server to refresh space's digest once the element is visible, if the
 * digest is missing or stale.
 */
function useDigestRefresh(
    ref: React.RefObject<HTMLElement | null>,
    projectId: string,
    space: SpaceRow,
) {
    const stale = isDigestStale(space);
    const requestKey = `${space.key}@${spaceActiveAt(space)}`;
    useEffect(() => {
        const element = ref.current;
        if (!stale || !element || requestedDigests.has(requestKey)) {
            return;
        }
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                observer.disconnect();
                requestedDigests.add(requestKey);
                apiRequest(
                    'POST',
                    `/api/projects/${projectId}/spaces/${space.key}/digest`,
                ).catch((e) =>
                    console.warn(
                        'Refreshing digest of',
                        space.key,
                        'failed',
                        e,
                    ),
                );
            }
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, [ref, stale, requestKey, projectId, space.key]);
}

function SpaceCard({
    projectId,
    space,
    now,
    renaming,
    onStartRename,
    onRename,
    onDelete,
}: {
    projectId: string;
    space: SpaceRow;
    now: Date;
    renaming: boolean;
    onStartRename: () => void;
    onRename: (title: string) => void;
    onDelete: () => void;
}) {
    const ref = useRef<HTMLElement>(null);
    useDigestRefresh(ref, projectId, space);
    const [menuOpen, setMenuOpen] = useState(false);
    const title = space.title || 'Untitled space';

    const digest = space.digest;
    const threads = digest?.threads ?? [];
    const time = formatTimeAgo(spaceActiveAt(space), now);

    return (
        <article
            ref={ref}
            className={cn(
                'group relative h-full flex flex-col rounded-xl border bg-white p-4 transition hover:border-gray-300 hover:shadow-sm has-[>h3_a:focus-visible]:ring-2 has-[>h3_a:focus-visible]:ring-blue-500',
                menuOpen ? 'border-gray-300 shadow-sm' : 'border-gray-200',
            )}
        >
            {renaming ? (
                <RenameInput
                    initialTitle={space.title}
                    onDone={onRename}
                    className="-ml-2 px-2 py-0.5 text-sm font-semibold text-gray-900"
                />
            ) : (
                <h3 className="pr-7 text-sm font-semibold text-gray-900 line-clamp-2">
                    {/* Covers the whole card, so that it can be clicked anywhere */}
                    <Link
                        href={`/p/${projectId}/space/${space.key}`}
                        className={cn(
                            'after:absolute after:inset-0 after:rounded-xl focus:outline-none',
                            !space.title && 'italic text-gray-500 font-medium',
                        )}
                    >
                        {title}
                    </Link>
                </h3>
            )}
            {/* Above the link that covers the card, and threads of other cards */}
            <div className="absolute top-3 right-3 z-20">
                <SpaceActionsMenu
                    title={title}
                    open={menuOpen}
                    onOpenChange={setMenuOpen}
                    onRename={onStartRename}
                    onDelete={onDelete}
                />
            </div>
            <p className="mt-0.5 text-xs text-gray-500">
                {space.lastActiveAt ? `Active ${time}` : `Created ${time}`}
            </p>

            {digest?.gist && (
                <p className="mt-2 text-sm text-gray-600 line-clamp-3">
                    {digest.gist}
                </p>
            )}

            {threads.length > 0 && (
                <ul className="mt-2 -mx-1.5">
                    {threads.slice(0, CARD_THREADS).map((thread) => (
                        <li key={thread.node}>
                            <Link
                                href={`/p/${projectId}/space/${space.key}/node/${thread.node}`}
                                title={thread.summary}
                                className="relative z-10 flex items-center gap-2 rounded-md px-1.5 py-0.5 text-sm text-gray-700 hover:bg-gray-100"
                            >
                                <GitBranch
                                    className="w-3.5 h-3.5 shrink-0 text-gray-400"
                                    aria-hidden="true"
                                />
                                <span className="truncate">
                                    {thread.title || 'Untitled branch'}
                                </span>
                            </Link>
                        </li>
                    ))}
                    {threads.length > CARD_THREADS && (
                        <li className="px-1.5 py-0.5 text-xs text-gray-500">
                            +{threads.length - CARD_THREADS} more
                        </li>
                    )}
                </ul>
            )}

            {digest && !digest.gist && threads.length === 0 && (
                <p className="mt-2 text-xs text-gray-400 italic">
                    No messages yet
                </p>
            )}
        </article>
    );
}
