import { any, update } from '@bensku/y-query';
import { useQuery } from '@bensku/y-query-react';
import {
    Check,
    ChevronsUpDown,
    Folder,
    Pencil,
    Plus,
    Share2,
    Trash2,
    UserRound,
} from 'lucide-react';
import { type FormEvent, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { navigate } from 'wouter/use-browser-location';
import type * as Y from 'yjs';
import type { CreateProjectResponse } from '@/api/project';
import { ShareDialog } from '@/components/header/share-dialog';
import { ConfirmDialog, ErrorDialog } from '@/components/ui/confirm-dialog';
import {
    Dropdown,
    DropdownItem,
    DropdownSeparator,
} from '@/components/ui/dropdown';
import { useProject } from '@/context/project';
import { useUser } from '@/context/user';
import { useAutoFocus } from '@/hooks/useAutoFocus';
import { ProjectTable } from '@/tables/user';
import { apiRequest } from '@/utils/api';
import { cn } from '@/utils/cn';

type ProjectDialog = 'create' | 'rename' | 'share' | 'delete';

/**
 * Name of user's default project. It is always shown with this name, and
 * can't be renamed in UI.
 */
export const PERSONAL_PROJECT_NAME = 'Personal';

/**
 * Gets name of a project to show.
 * @param projectId Project id.
 * @param name Name of the project in user's list of projects, if any.
 * @param defaultProject Id of user's default project.
 */
export function projectName(
    projectId: string,
    name: string | undefined,
    defaultProject: string,
): string {
    if (projectId === defaultProject) {
        return PERSONAL_PROJECT_NAME;
    }
    return name ?? 'Project';
}

/**
 * Menu for switching between user's projects, and managing the open one.
 */
export function ProjectSwitcher() {
    const { userDoc } = useUser();
    if (!userDoc) {
        return <div className="h-9" />;
    }
    return <ProjectMenu userDoc={userDoc} />;
}

function ProjectMenu({ userDoc }: { userDoc: Y.Doc }) {
    const { defaultProject } = useUser();
    const { projectId } = useProject();
    const projects = useQuery(
        userDoc,
        ProjectTable,
        () => any(),
        [],
        'content',
    );
    const [dialog, setDialog] = useState<ProjectDialog | null>(null);
    const [error, setError] = useState<string | null>(null);

    // Personal project is listed apart from others
    const others = projects
        .filter((project) => project.key !== defaultProject)
        .sort((a, b) => a.name.localeCompare(b.name));
    const current = projects.find((project) => project.key === projectId);
    const isDefault = projectId === defaultProject;
    const name = projectName(projectId, current?.name, defaultProject);
    const Icon = isDefault ? UserRound : Folder;

    const close = () => setDialog(null);

    const item = (key: string, itemName: string) => (
        <DropdownItem
            key={key}
            onClick={() => navigate(`/p/${key}`)}
            icon={
                key === defaultProject ? (
                    <UserRound className="w-full h-full" />
                ) : (
                    <Folder className="w-full h-full" />
                )
            }
        >
            <span className="flex-1 min-w-0 truncate max-w-48">{itemName}</span>
            <Check
                className={cn(
                    'w-4 h-4 shrink-0 text-gray-500',
                    key !== projectId && 'invisible',
                )}
                aria-label={key === projectId ? 'Open' : undefined}
            />
        </DropdownItem>
    );

    return (
        <>
            <Dropdown
                align="left"
                trigger={
                    <button
                        type="button"
                        className="w-full px-2 py-1.5 rounded-lg text-lg font-semibold text-gray-800 hover:bg-gray-200 flex items-center gap-2 transition-colors"
                        title="Switch project"
                    >
                        <Icon
                            className="w-5 h-5 shrink-0 text-gray-500"
                            aria-hidden="true"
                        />
                        <span className="flex-1 min-w-0 truncate text-left">
                            {name}
                        </span>
                        <ChevronsUpDown
                            className="w-4 h-4 shrink-0 text-gray-400"
                            aria-hidden="true"
                        />
                    </button>
                }
            >
                <div className="max-h-72 overflow-y-auto">
                    {item(defaultProject, PERSONAL_PROJECT_NAME)}
                    {others.length > 0 && <DropdownSeparator />}
                    {others.map((project) => item(project.key, project.name))}
                </div>
                <DropdownSeparator />
                <DropdownItem
                    onClick={() => setDialog('create')}
                    icon={<Plus className="w-full h-full" />}
                >
                    New project
                </DropdownItem>
                {current && !isDefault && (
                    <DropdownItem
                        onClick={() => setDialog('rename')}
                        icon={<Pencil className="w-full h-full" />}
                    >
                        Rename project
                    </DropdownItem>
                )}
                {/* Personal project collects everything; its spaces can be shared */}
                {!isDefault && (
                    <DropdownItem
                        onClick={() => setDialog('share')}
                        icon={<Share2 className="w-full h-full" />}
                    >
                        Share project
                    </DropdownItem>
                )}
                {!isDefault && (
                    <DropdownItem
                        onClick={() => setDialog('delete')}
                        destructive
                        icon={<Trash2 className="w-full h-full" />}
                    >
                        Delete project
                    </DropdownItem>
                )}
            </Dropdown>

            {dialog === 'create' && (
                <NameDialog
                    title="New project"
                    confirmLabel="Create"
                    initialName=""
                    onCancel={close}
                    onDone={async (name) => {
                        const { id } = await apiRequest<CreateProjectResponse>(
                            'POST',
                            '/api/projects',
                            { name },
                        );
                        close();
                        navigate(`/p/${id}`);
                    }}
                />
            )}
            {dialog === 'rename' && (
                <NameDialog
                    title="Rename project"
                    confirmLabel="Rename"
                    initialName={name}
                    onCancel={close}
                    onDone={async (newName) => {
                        close();
                        update(userDoc, ProjectTable, {
                            key: projectId,
                            name: newName,
                        });
                    }}
                />
            )}
            {dialog === 'share' && <ShareDialog isOpen onClose={close} />}
            {dialog === 'delete' && (
                <ConfirmDialog
                    isOpen
                    onCancel={close}
                    onConfirm={() => {
                        close();
                        // Server removes it from our projects too
                        apiRequest('DELETE', `/api/projects/${projectId}`)
                            .then(() => navigate(`/p/${defaultProject}`))
                            .catch((e) =>
                                setError(
                                    `Deleting project failed: ${e.message}`,
                                ),
                            );
                    }}
                    title="Delete project?"
                    message={`Are you sure you want to delete "${name}" and all of its spaces?`}
                    confirmLabel="Delete"
                    confirmVariant="danger"
                />
            )}
            {error && (
                <ErrorDialog message={error} onClose={() => setError(null)} />
            )}
        </>
    );
}

/**
 * Small dialog that asks for a name.
 */
function NameDialog({
    title,
    confirmLabel,
    initialName,
    onCancel,
    onDone,
}: {
    title: string;
    confirmLabel: string;
    initialName: string;
    onCancel: () => void;
    /**
     * Called with the new name. If it fails, the error is shown in dialog.
     */
    onDone: (name: string) => Promise<void>;
}) {
    const [name, setName] = useState(initialName);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    useAutoFocus(true, inputRef, true);
    const trimmed = name.trim();

    const handleSubmit = (event: FormEvent) => {
        event.preventDefault();
        if (!trimmed || busy) {
            return;
        }
        setBusy(true);
        setError(null);
        onDone(trimmed)
            .catch((e: Error) => setError(e.message))
            .finally(() => setBusy(false));
    };

    return createPortal(
        // biome-ignore lint/a11y/noStaticElementInteractions: backdrop click-to-close is intentional
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
            onClick={(event) => {
                if (event.target === event.currentTarget) {
                    onCancel();
                }
            }}
            onKeyDown={(event) => {
                if (event.key === 'Escape') {
                    onCancel();
                }
            }}
            role="presentation"
        >
            <form
                onSubmit={handleSubmit}
                className="max-w-sm w-full mx-4 bg-white rounded-lg shadow-xl p-6"
                aria-labelledby="name-dialog-title"
            >
                <h2
                    id="name-dialog-title"
                    className="text-lg font-semibold text-gray-900 mb-4"
                >
                    {title}
                </h2>
                <input
                    ref={inputRef}
                    type="text"
                    value={name}
                    maxLength={200}
                    onChange={(event) => setName(event.target.value)}
                    aria-label="Name"
                    placeholder="Project name"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 focus:border-blue-500 focus:outline-none"
                />
                {error && (
                    <p role="alert" className="mt-2 text-sm text-red-600">
                        {error}
                    </p>
                )}
                <div className="mt-6 flex justify-end gap-3">
                    <button
                        type="button"
                        onClick={onCancel}
                        className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors"
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        disabled={!trimmed || busy}
                        className="px-4 py-2 text-sm font-medium rounded-lg transition-colors bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
                    >
                        {confirmLabel}
                    </button>
                </div>
            </form>
        </div>,
        document.body,
    );
}
