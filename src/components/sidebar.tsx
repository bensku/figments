import { any, type Row } from '@bensku/y-query';
import { useQuery } from '@bensku/y-query-react';
import {
    House,
    PanelLeftClose,
    PanelLeftOpen,
    Pin,
    Plus,
    Settings,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type * as Y from 'yjs';
import { ProjectSwitcher } from '@/components/project-switcher';
import { SettingsModal } from '@/components/settings/modal';
import {
    RenameInput,
    SpaceActionsMenu,
    useSpaceActions,
} from '@/components/space-actions';
import { Avatar } from '@/components/ui/avatar';
import { IconButton } from '@/components/ui/icon-button';
import { NavItem } from '@/components/ui/nav-item';
import { useProject } from '@/context/project';
import { useUI } from '@/context/ui';
import { useUser } from '@/context/user';
import { useCreateSpace } from '@/hooks/useCreateSpace';
import { SpaceTable, spaceActiveAt } from '@/tables/project';
import { cn } from '@/utils/cn';
import { groupByDate } from '@/utils/date-groups';

type SpaceRow = Row<typeof SpaceTable>;

/**
 * Hover intent delays (ms) for peeking, so that the sidebar doesn't open when
 * the pointer just passes over the rail, or close when it briefly leaves.
 */
const PEEK_OPEN_DELAY = 150;
const PEEK_CLOSE_DELAY = 300;

/**
 * Sidebar with spaces of the open project. When collapsed, a narrow rail stays visible.
 * Hovering over the rail's empty area shows the sidebar on top of content.
 */
export const Sidebar = ({ openSpace }: { openSpace: string }) => {
    const { displayName } = useUser();
    const { projectId, projectDoc, projectSynced } = useProject();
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

    const createSpace = useCreateSpace();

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
                projectId={projectId}
                inert={!sidebarCollapsed}
                displayName={displayName}
                canCreate={!!createSpace}
                onExpand={() => setCollapsed(false)}
                onCreateSpace={() => createSpace?.()}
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
                    'absolute left-0 top-0 z-20 w-64 h-full bg-surface-sunken border-r border-line flex flex-col',
                    'transition-[translate,box-shadow] duration-200',
                    panelVisible ? 'translate-x-0' : '-translate-x-full',
                    isOverlay && 'shadow-dialog',
                )}
            >
                <SidebarHeader
                    isOverlay={isOverlay}
                    onCollapse={() => setCollapsed(true)}
                    onPin={() => setCollapsed(false)}
                />

                <div className="px-2 pt-2 space-y-px">
                    <NavItem
                        href={`/p/${projectId}`}
                        active={!openSpace}
                        icon={<House className="w-full h-full" />}
                    >
                        Home
                    </NavItem>
                    <NavItem
                        onClick={createSpace}
                        disabled={!createSpace}
                        icon={<Plus className="w-full h-full" />}
                    >
                        New Space
                    </NavItem>
                </div>

                {!projectDoc || !projectSynced ? (
                    <div className="flex-1 p-4 text-fg-subtle text-sm">
                        Loading...
                    </div>
                ) : (
                    <SpaceList
                        projectId={projectId}
                        doc={projectDoc}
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
        <div className="h-14 shrink-0 px-3 border-b border-line flex items-center justify-between">
            <div className="flex-1 min-w-0 -ml-1 mr-2">
                <ProjectSwitcher />
            </div>
            <IconButton label={label} onClick={isOverlay ? onPin : onCollapse}>
                {isOverlay ? (
                    <Pin className="w-5 h-5" aria-hidden="true" />
                ) : (
                    <PanelLeftClose className="w-5 h-5" aria-hidden="true" />
                )}
            </IconButton>
        </div>
    );
}

/**
 * Narrow strip with the most important actions, shown when the sidebar is
 * collapsed.
 */
function SidebarRail({
    projectId,
    inert,
    displayName,
    canCreate,
    onExpand,
    onCreateSpace,
    onOpenSettings,
    onPeekStart,
    onPeekCancel,
}: {
    projectId: string;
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
            className="absolute left-0 top-0 w-12 h-full bg-surface-sunken border-r border-line flex flex-col items-center"
        >
            <div className="h-14 shrink-0 flex items-center">
                <IconButton label="Expand sidebar" onClick={onExpand}>
                    <PanelLeftOpen className="w-5 h-5" aria-hidden="true" />
                </IconButton>
            </div>
            <IconButton label="Home" href={`/p/${projectId}`} className="mt-2">
                <House className="w-5 h-5" aria-hidden="true" />
            </IconButton>
            <IconButton
                label="New space"
                onClick={onCreateSpace}
                disabled={!canCreate}
                className="mt-1"
            >
                <Plus className="w-5 h-5" aria-hidden="true" />
            </IconButton>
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
                className="mb-3 rounded-full focus-visible:focus-ring"
                aria-label="Settings"
                title="Settings"
            >
                <Avatar name={displayName} />
            </button>
        </div>
    );
}

function SpaceList({
    projectId,
    doc,
    openSpace,
}: {
    projectId: string;
    doc: Y.Doc;
    openSpace: string;
}) {
    const spaces = useQuery(doc, SpaceTable, () => any(), [], 'content');
    const actions = useSpaceActions(doc, openSpace);

    const openTitle = spaces.find((space) => space.key === openSpace)?.title;
    useEffect(() => {
        document.title = openTitle ? `${openTitle} · Figments` : 'Figments';
    }, [openTitle]);

    if (spaces.length === 0) {
        return (
            <div className="flex-1 px-4 py-4 text-sm text-fg-subtle italic">
                No spaces yet
            </div>
        );
    }

    return (
        <nav aria-label="Spaces" className="flex-1 overflow-y-auto px-2 pb-2">
            {groupByDate(spaces, spaceActiveAt, new Date()).map((group) => (
                <section key={group.label}>
                    <h2 className="sticky top-0 z-10 bg-surface-sunken px-control-x pt-4 pb-1 text-xs font-medium text-fg-muted">
                        {group.label}
                    </h2>
                    <ul>
                        {group.items.map((space) => (
                            <li key={space.key} className="mb-px">
                                {actions.renamingId === space.key ? (
                                    <RenameInput
                                        initialTitle={space.title}
                                        onDone={(title) =>
                                            actions.rename(space, title)
                                        }
                                    />
                                ) : (
                                    <SpaceItem
                                        projectId={projectId}
                                        space={space}
                                        active={space.key === openSpace}
                                        onRename={() =>
                                            actions.startRename(space)
                                        }
                                        onDelete={() =>
                                            actions.requestDelete(space)
                                        }
                                    />
                                )}
                            </li>
                        ))}
                    </ul>
                </section>
            ))}
            {actions.deleteDialog}
        </nav>
    );
}

function SpaceItem({
    projectId,
    space,
    active,
    onRename,
    onDelete,
}: {
    projectId: string;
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
            className="group relative"
            onContextMenu={(e) => {
                e.preventDefault();
                setMenuOpen(true);
            }}
        >
            <NavItem
                href={`/p/${projectId}/space/${space.key}`}
                title={title}
                active={active}
                highlighted={menuOpen}
                className="pr-9"
            >
                {space.title ? title : <i className="opacity-70">{title}</i>}
            </NavItem>
            <div className="absolute inset-y-0 right-1 flex items-center">
                <SpaceActionsMenu
                    title={title}
                    open={menuOpen}
                    onOpenChange={setMenuOpen}
                    onRename={onRename}
                    onDelete={onDelete}
                    visible={active}
                />
            </div>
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
        <div className="p-2 border-t border-line">
            <button
                type="button"
                onClick={onOpenSettings}
                className="group w-full p-2 rounded-control hover:bg-hover flex items-center gap-3 transition-colors focus-visible:focus-ring"
                title="Settings"
            >
                <Avatar name={displayName} />
                <span className="flex-1 min-w-0 text-left text-sm font-medium text-fg truncate">
                    {displayName}
                </span>
                <Settings
                    className="w-4 h-4 text-fg-subtle group-hover:text-fg"
                    aria-hidden="true"
                />
            </button>
        </div>
    );
}
