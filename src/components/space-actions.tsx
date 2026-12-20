import { type Row, update } from '@bensku/y-query';
import { MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { navigate } from 'wouter/use-browser-location';
import type * as Y from 'yjs';
import { ConfirmDialog, ErrorDialog } from '@/components/ui/confirm-dialog';
import { Dropdown, DropdownItem } from '@/components/ui/dropdown';
import { useProject } from '@/context/project';
import { useAutoFocus } from '@/hooks/useAutoFocus';
import { SpaceTable } from '@/tables/project';
import { apiRequest } from '@/utils/api';
import { cn } from '@/utils/cn';

type SpaceRow = Row<typeof SpaceTable>;

/**
 * Renaming and deleting spaces, shared by everything that lists them.
 * @param doc Project document.
 * @param openSpace Id of space that is open, if any. If it is deleted, home
 * page of project is opened instead.
 */
export function useSpaceActions(doc: Y.Doc, openSpace?: string) {
    const { projectId } = useProject();
    const [renamingId, setRenamingId] = useState<string | null>(null);
    const [deleting, setDeleting] = useState<SpaceRow | null>(null);
    const [error, setError] = useState<string | null>(null);

    const rename = (space: SpaceRow, title: string) => {
        setRenamingId(null);
        // Title written by user is not replaced by generated ones, so
        // keeping the title as it is does not count as writing it
        if (title && title !== space.title) {
            update(doc, SpaceTable, {
                key: space.key,
                title,
                titleGenerated: false,
            });
        }
    };

    const confirmDelete = () => {
        if (!deleting) return;
        // Server removes the space from project, and deletes its content
        apiRequest(
            'DELETE',
            `/api/projects/${projectId}/spaces/${deleting.key}`,
        ).catch((e) => setError(`Deleting space failed: ${e.message}`));
        if (deleting.key === openSpace) {
            navigate(`/p/${projectId}`);
        }
        setDeleting(null);
    };

    const deleteDialog: ReactNode = error ? (
        <ErrorDialog message={error} onClose={() => setError(null)} />
    ) : (
        deleting && (
            <ConfirmDialog
                isOpen
                onConfirm={confirmDelete}
                onCancel={() => setDeleting(null)}
                title="Delete space?"
                message={`Are you sure you want to delete "${deleting.title || 'Untitled space'}"?`}
                confirmLabel="Delete"
                confirmVariant="danger"
            />
        )
    );

    return {
        /**
         * Id of space whose title is being edited.
         */
        renamingId,
        startRename: (space: SpaceRow) => setRenamingId(space.key),
        /**
         * Finishes renaming. Empty title cancels it.
         */
        rename,
        requestDelete: (space: SpaceRow) => setDeleting(space),
        /**
         * Confirmation dialog for deleting, to be rendered somewhere.
         */
        deleteDialog,
    };
}

/**
 * Button that opens menu of actions for a space. It is hidden until its
 * parent `group` is hovered, unless the menu is open or visible is set.
 * On touch screens, it is always visible.
 */
export function SpaceActionsMenu({
    title,
    open,
    onOpenChange,
    onRename,
    onDelete,
    visible = false,
    className,
}: {
    title: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onRename: () => void;
    onDelete: () => void;
    visible?: boolean;
    /**
     * Classes of the button, e.g. colors.
     */
    className?: string;
}) {
    return (
        <Dropdown
            open={open}
            onOpenChange={onOpenChange}
            align="right"
            position="auto"
            trigger={
                <button
                    type="button"
                    className={cn(
                        'p-1 rounded-md transition-opacity',
                        open || visible
                            ? 'opacity-100'
                            : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100',
                        className ?? 'text-gray-500 hover:bg-gray-200',
                    )}
                    aria-label={`Actions for ${title}`}
                    title="More actions"
                >
                    <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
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
    );
}

/**
 * Inline editor for space title. Enter or blur saves, Escape cancels.
 * Empty title is given to onDone on cancel, or when the title was cleared.
 */
export function RenameInput({
    initialTitle,
    onDone,
    className,
}: {
    initialTitle: string;
    onDone: (title: string) => void;
    /**
     * Classes of the input, e.g. padding and text size.
     */
    className?: string;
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
            className={cn(
                'w-full bg-white border border-blue-500 rounded-lg focus:outline-none',
                className ?? 'px-3 py-1.5 text-sm',
            )}
        />
    );
}
