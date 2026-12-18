import { any, type Row, update, upsert } from '@bensku/y-query';
import { useQuery } from '@bensku/y-query-react';
import type { HocuspocusProvider } from '@hocuspocus/provider';
import {
    MoreHorizontal,
    PanelLeftClose,
    PanelLeftOpen,
    Pencil,
    Pin,
    Plus,
    Settings,
    Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { navigate } from 'wouter/use-browser-location';
import type * as Y from 'yjs';
import { SettingsModal } from '@/components/settings/modal';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dropdown, DropdownItem } from '@/components/ui/dropdown';
import { useUI } from '@/context/ui';
import { useUser } from '@/context/user';
import { useAutoFocus } from '@/hooks/useAutoFocus';
import { sendMessage } from '@/sync/hocuspocus';
import { SpaceTable } from '@/tables/user';
import { cn } from '@/utils/cn';

type SpaceRow = Row<typeof SpaceTable>;

/**
 * Hover intent delays (ms) for peeking, so that the sidebar doesn't open when
 * the pointer just passes over the rail, or close when it briefly leaves.
 */
const PEEK_OPEN_DELAY = 150;
const PEEK_CLOSE_DELAY = 300;

const ICON_BUTTON =
    'p-1.5 rounded-lg text-gray-500 hover:text-gray-800 hover:bg-gray-200 transition-colors';

/**
 * Sidebar with user's spaces. When collapsed, a narrow rail stays visible.
 * Hovering over the rail's empty area shows the sidebar on top of content.
 */
export const Sidebar = ({ openSpace }: { openSpace: string }) => {
    const { displayName, userDoc, userProvider } = useUser();
    const { sidebarCollapsed, setSidebarCollapsed } = useUI();
    const [peeking, setPeeking] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);

    const peekTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const cancelPeek = () => clearTimeout(peekTimer.current);
    const schedulePeek = (value: boolean, delay: number) => {
        cancelPeek();
        peekTimer.current = setTimeout(() => setPeeking(value), delay);
    };
    useEffect(() => () => clearTimeout(peekTimer.current), []);

    const isOverlay = sidebarCollapsed && peeking;
    const panelVisible = !sidebarCollapsed || peeking;

    const createSpace = () => {
        if (!userDoc) return;
        const spaceId = crypto.randomUUID();
        upsert(userDoc, SpaceTable, {
            key: spaceId,
            title: '',
            createdAt: Date.now(),
        });
        navigate(`/space/${spaceId}`);
    };

    const setCollapsed = (collapsed: boolean) => {
        // Collapsing ends peeking too, so the panel slides away even though
        // the pointer is still over it
        cancelPeek();
        setPeeking(false);
        setSidebarCollapsed(collapsed);
    };

    const openSettings = () => setSettingsOpen(true);

    return (
        <div className="relative h-full shrink-0">
            {/* Takes up space in the layout */}
            <div
                className={cn(
                    'h-full transition-[width] duration-200',
                    sidebarCollapsed ? 'w-12' : 'w-64',
                )}
            />

            <SidebarRail
                inert={!sidebarCollapsed}
                displayName={displayName}
                canCreate={!!userDoc}
                onExpand={() => setCollapsed(false)}
                onCreateSpace={createSpace}
                onOpenSettings={openSettings}
                onPeekStart={() => schedulePeek(true, PEEK_OPEN_DELAY)}
                onPeekCancel={cancelPeek}
            />

            {/* biome-ignore lint/a11y/noStaticElementInteractions: Hover detection for peeking */}
            <div
                inert={!panelVisible}
                onMouseEnter={cancelPeek}
                onMouseLeave={() => schedulePeek(false, PEEK_CLOSE_DELAY)}
                className={cn(
                    'absolute left-0 top-0 z-20 w-64 h-full bg-gray-50 border-r border-gray-200 flex flex-col',
                    'transition-[translate,box-shadow] duration-200',
                    panelVisible ? 'translate-x-0' : '-translate-x-full',
                    isOverlay && 'shadow-xl',
                )}
            >
                <SidebarHeader
                    isOverlay={isOverlay}
                    onCollapse={() => setCollapsed(true)}
                    onPin={() => setCollapsed(false)}
                />

                <div className="px-2 pt-2">
                    <button
                        type="button"
                        onClick={createSpace}
                        disabled={!userDoc}
                        className="w-full px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 rounded-lg flex items-center gap-2"
                    >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                        New Space
                    </button>
                </div>

                {!userDoc || !userProvider ? (
                    <div className="flex-1 p-4 text-gray-400 text-sm">
                        Loading...
                    </div>
                ) : (
                    <SpaceList
                        doc={userDoc}
                        provider={userProvider}
                        openSpace={openSpace}
                    />
                )}

                <UserCard
                    displayName={displayName}
                    onOpenSettings={openSettings}
                />
            </div>

            {settingsOpen && (
                <SettingsModal
                    isOpen={settingsOpen}
                    onClose={() => setSettingsOpen(false)}
                    defaultTab="general"
                />
            )}
        </div>
    );
};

function SidebarHeader({
    isOverlay,
    onCollapse,
    onPin,
}: {
    isOverlay: boolean;
    onCollapse: () => void;
    onPin: () => void;
}) {
    const label = isOverlay ? 'Keep sidebar open' : 'Collapse sidebar';
    return (
        <div className="h-14 shrink-0 px-3 border-b border-gray-200 flex items-center justify-between">
            <h1 className="text-lg font-semibold text-gray-800">Figments</h1>
            <button
                type="button"
                onClick={isOverlay ? onPin : onCollapse}
                className={ICON_BUTTON}
                aria-label={label}
                title={label}
            >
                {isOverlay ? (
                    <Pin className="w-5 h-5" aria-hidden="true" />
                ) : (
                    <PanelLeftClose className="w-5 h-5" aria-hidden="true" />
                )}
            </button>
        </div>
    );
}

/**
 * Narrow strip with the most important actions, shown when the sidebar is
 * collapsed.
 */
function SidebarRail({
    inert,
    displayName,
    canCreate,
    onExpand,
    onCreateSpace,
    onOpenSettings,
    onPeekStart,
    onPeekCancel,
}: {
    inert: boolean;
    displayName: string;
    canCreate: boolean;
    onExpand: () => void;
    onCreateSpace: () => void;
    onOpenSettings: () => void;
    onPeekStart: () => void;
    onPeekCancel: () => void;
}) {
    return (
        <div
            inert={inert}
            className="absolute left-0 top-0 w-12 h-full bg-gray-50 border-r border-gray-200 flex flex-col items-center"
        >
            <div className="h-14 shrink-0 flex items-center">
                <button
                    type="button"
                    onClick={onExpand}
                    className={ICON_BUTTON}
                    aria-label="Expand sidebar"
                    title="Expand sidebar"
                >
                    <PanelLeftOpen className="w-5 h-5" aria-hidden="true" />
                </button>
            </div>
            <button
                type="button"
                onClick={onCreateSpace}
                disabled={!canCreate}
                className={cn(ICON_BUTTON, 'mt-2')}
                aria-label="New space"
                title="New space"
            >
                <Plus className="w-5 h-5" aria-hidden="true" />
            </button>
            {/* Empty area reveals the sidebar on hover */}
            {/* biome-ignore lint/a11y/noStaticElementInteractions: Hover detection for peeking */}
            <div
                className="flex-1 w-full"
                onMouseEnter={onPeekStart}
                onMouseLeave={onPeekCancel}
            />
            <button
                type="button"
                onClick={onOpenSettings}
                className="mb-3 rounded-full"
                aria-label="Settings"
                title="Settings"
            >
                <Avatar displayName={displayName} />
            </button>
        </div>
    );
}

interface SpaceGroup {
    label: string;
    spaces: SpaceRow[];
}

/**
 * Groups spaces by how long ago they were created, newest first.
 */
function groupSpaces(spaces: SpaceRow[], now: Date): SpaceGroup[] {
    const daysAgo = (days: number) =>
        new Date(
            now.getFullYear(),
            now.getMonth(),
            now.getDate() - days,
        ).getTime();
    const recent = [
        { label: 'Today', since: daysAgo(0) },
        { label: 'Yesterday', since: daysAgo(1) },
        { label: 'Previous 7 days', since: daysAgo(7) },
        { label: 'Previous 30 days', since: daysAgo(30) },
    ];

    const groups: SpaceGroup[] = [];
    const sorted = [...spaces].sort((a, b) => b.createdAt - a.createdAt);
    for (const space of sorted) {
        const created = new Date(space.createdAt);
        const label =
            recent.find((group) => space.createdAt >= group.since)?.label ??
            created.toLocaleDateString(undefined, {
                month: 'long',
                year:
                    created.getFullYear() === now.getFullYear()
                        ? undefined
                        : 'numeric',
            });
        const last = groups.at(-1);
        if (last?.label === label) {
            last.spaces.push(space);
        } else {
            groups.push({ label, spaces: [space] });
        }
    }
    return groups;
}

function SpaceList({
    doc,
    provider,
    openSpace,
}: {
    doc: Y.Doc;
    provider: HocuspocusProvider;
    openSpace: string;
}) {
    const spaces = useQuery(doc, SpaceTable, () => any(), [], 'content');
    const [renamingSpaceId, setRenamingSpaceId] = useState<string | null>(null);
    const [deletingSpace, setDeletingSpace] = useState<SpaceRow | null>(null);

    const openTitle = spaces.find((space) => space.key === openSpace)?.title;
    useEffect(() => {
        document.title = openTitle ? `${openTitle} · Figments` : 'Figments';
    }, [openTitle]);

    const handleRename = (spaceId: string, title: string) => {
        setRenamingSpaceId(null);
        if (title) {
            update(doc, SpaceTable, { key: spaceId, title });
        }
    };

    const handleConfirmDelete = () => {
        if (!deletingSpace) return;

        // Server removes the space from our doc, and deletes its content
        sendMessage(provider, {
            type: 'deleteSpace',
            space: deletingSpace.key,
        });

        // If we're deleting the currently open space, navigate to home
        if (deletingSpace.key === openSpace) {
            navigate('/');
        }

        setDeletingSpace(null);
    };

    if (spaces.length === 0) {
        return (
            <div className="flex-1 px-4 py-4 text-sm text-gray-400 italic">
                No spaces yet
            </div>
        );
    }

    return (
        <nav aria-label="Spaces" className="flex-1 overflow-y-auto px-2 pb-2">
            {groupSpaces(spaces, new Date()).map((group) => (
                <section key={group.label}>
                    <h2 className="sticky top-0 z-10 bg-gray-50 px-3 pt-4 pb-1 text-xs font-medium text-gray-500">
                        {group.label}
                    </h2>
                    <ul>
                        {group.spaces.map((space) => (
                            <li key={space.key}>
                                {renamingSpaceId === space.key ? (
                                    <RenameInput
                                        initialTitle={space.title}
                                        onDone={(title) =>
                                            handleRename(space.key, title)
                                        }
                                    />
                                ) : (
                                    <SpaceItem
                                        space={space}
                                        active={space.key === openSpace}
                                        onRename={() =>
                                            setRenamingSpaceId(space.key)
                                        }
                                        onDelete={() => setDeletingSpace(space)}
                                    />
                                )}
                            </li>
                        ))}
                    </ul>
                </section>
            ))}

            {deletingSpace && (
                <ConfirmDialog
                    isOpen
                    onConfirm={handleConfirmDelete}
                    onCancel={() => setDeletingSpace(null)}
                    title="Delete space?"
                    message={`Are you sure you want to delete "${deletingSpace.title || 'Untitled space'}"?`}
                    confirmLabel="Delete"
                    confirmVariant="danger"
                />
            )}
        </nav>
    );
}

function SpaceItem({
    space,
    active,
    onRename,
    onDelete,
}: {
    space: SpaceRow;
    active: boolean;
    onRename: () => void;
    onDelete: () => void;
}) {
    const [menuOpen, setMenuOpen] = useState(false);
    const title = space.title || 'Untitled space';

    return (
        // biome-ignore lint/a11y/noStaticElementInteractions: Context menu is a shortcut for the visible menu button
        <div
            className="group relative mb-px"
            onContextMenu={(e) => {
                e.preventDefault();
                setMenuOpen(true);
            }}
        >
            <Link
                href={`/space/${space.key}`}
                title={title}
                aria-current={active ? 'page' : undefined}
                className={cn(
                    'block truncate pl-3 pr-9 py-1.5 rounded-lg text-sm transition-colors',
                    active
                        ? 'bg-blue-100 text-blue-800 font-medium'
                        : 'text-gray-700 hover:bg-gray-100',
                    menuOpen && !active && 'bg-gray-100',
                    !space.title && 'italic text-gray-500',
                )}
            >
                {title}
            </Link>
            <div className="absolute inset-y-0 right-1 flex items-center">
                <Dropdown
                    open={menuOpen}
                    onOpenChange={setMenuOpen}
                    align="right"
                    position="auto"
                    trigger={
                        <button
                            type="button"
                            className={cn(
                                'p-1 rounded-md transition-opacity',
                                active
                                    ? 'text-blue-700 hover:bg-blue-200'
                                    : 'text-gray-500 hover:bg-gray-200',
                                // Always visible on touch screens
                                menuOpen || active
                                    ? 'opacity-100'
                                    : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100',
                            )}
                            aria-label={`Actions for ${title}`}
                            title="More actions"
                        >
                            <MoreHorizontal
                                className="w-4 h-4"
                                aria-hidden="true"
                            />
                        </button>
                    }
                >
                    <DropdownItem
                        onClick={onRename}
                        icon={<Pencil className="w-full h-full" />}
                    >
                        Rename
                    </DropdownItem>
                    <DropdownItem
                        onClick={onDelete}
                        destructive
                        icon={<Trash2 className="w-full h-full" />}
                    >
                        Delete
                    </DropdownItem>
                </Dropdown>
            </div>
        </div>
    );
}

/**
 * Inline editor for space title. Enter or blur saves, Escape cancels.
 * Empty title is given to onDone on cancel, or when the title was cleared.
 */
function RenameInput({
    initialTitle,
    onDone,
}: {
    initialTitle: string;
    onDone: (title: string) => void;
}) {
    const [title, setTitle] = useState(initialTitle);
    const inputRef = useRef<HTMLInputElement>(null);
    // Blur fires after Enter/Escape too, so only the first one counts
    const doneRef = useRef(false);
    useAutoFocus(true, inputRef, true);

    const finish = (value: string) => {
        if (doneRef.current) return;
        doneRef.current = true;
        onDone(value.trim());
    };

    return (
        <div className="mb-px">
            <input
                ref={inputRef}
                type="text"
                value={title}
                aria-label="Space title"
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') finish(title);
                    if (e.key === 'Escape') finish('');
                }}
                onBlur={() => finish(title)}
                className="w-full px-3 py-1.5 text-sm bg-white border border-blue-500 rounded-lg focus:outline-none"
            />
        </div>
    );
}

function Avatar({ displayName }: { displayName: string }) {
    return (
        <div className="w-8 h-8 shrink-0 rounded-full bg-gray-200 flex items-center justify-center text-sm font-medium text-gray-700">
            {displayName.slice(0, 2).toUpperCase()}
        </div>
    );
}

function UserCard({
    displayName,
    onOpenSettings,
}: {
    displayName: string;
    onOpenSettings: () => void;
}) {
    return (
        <div className="p-2 border-t border-gray-200">
            <button
                type="button"
                onClick={onOpenSettings}
                className="group w-full p-2 rounded-lg hover:bg-gray-100 flex items-center gap-3 transition-colors"
                title="Settings"
            >
                <Avatar displayName={displayName} />
                <span className="flex-1 min-w-0 text-left text-sm font-medium text-gray-800 truncate">
                    {displayName}
                </span>
                <Settings
                    className="w-4 h-4 text-gray-400 group-hover:text-gray-600"
                    aria-hidden="true"
                />
            </button>
        </div>
    );
}
