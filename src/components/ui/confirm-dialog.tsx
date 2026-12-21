import { useEffect, useId, useRef } from 'react';
import { Button } from './button';
import { Dialog, DialogActions, DialogTitle } from './dialog';

interface ConfirmDialogProps {
    isOpen: boolean;
    onConfirm: () => void;
    onCancel: () => void;
    title: string;
    message: string;
    confirmLabel?: string;
    confirmVariant?: 'danger' | 'primary';
    /**
     * Label of cancel button, or null to leave the button out.
     */
    cancelLabel?: string | null;
}

export function ConfirmDialog({
    isOpen,
    onConfirm,
    onCancel,
    title,
    message,
    confirmLabel = 'Confirm',
    confirmVariant = 'danger',
    cancelLabel = 'Cancel',
}: ConfirmDialogProps) {
    const confirmButtonRef = useRef<HTMLButtonElement>(null);
    const titleId = useId();
    const messageId = useId();

    // Focus confirm button when opened
    useEffect(() => {
        if (isOpen && confirmButtonRef.current) {
            confirmButtonRef.current.focus();
        }
    }, [isOpen]);

    if (!isOpen) return null;

    return (
        <Dialog
            onClose={onCancel}
            role="alertdialog"
            labelledBy={titleId}
            describedBy={messageId}
            className="max-w-sm p-panel"
        >
            <DialogTitle id={titleId}>{title}</DialogTitle>
            <p id={messageId} className="mt-2 text-sm text-fg-muted">
                {message}
            </p>
            <DialogActions>
                {cancelLabel !== null && (
                    <Button onClick={onCancel}>{cancelLabel}</Button>
                )}
                <Button
                    ref={confirmButtonRef}
                    variant={confirmVariant}
                    onClick={onConfirm}
                >
                    {confirmLabel}
                </Button>
            </DialogActions>
        </Dialog>
    );
}

/**
 * Tells user that something they did failed.
 */
export function ErrorDialog({
    message,
    onClose,
}: {
    message: string;
    onClose: () => void;
}) {
    return (
        <ConfirmDialog
            isOpen
            onConfirm={onClose}
            onCancel={onClose}
            title="Something went wrong"
            message={message}
            confirmLabel="OK"
            confirmVariant="primary"
            cancelLabel={null}
        />
    );
}
