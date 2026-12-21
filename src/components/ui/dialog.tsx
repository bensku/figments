import { type ReactNode, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/utils/cn';

interface DialogProps {
    /**
     * Called when user tries to dismiss the dialog with Escape or by
     * clicking outside of it. Leave out for dialogs that must be answered.
     */
    onClose?: () => void;
    /**
     * Alert dialogs interrupt the user to ask or tell them something.
     */
    role?: 'dialog' | 'alertdialog';
    /**
     * Id of the element that has title of the dialog.
     */
    labelledBy: string;
    describedBy?: string;
    /**
     * Width and layout of the dialog's content.
     */
    className?: string;
    children: ReactNode;
}

/**
 * Base of all dialogs: a panel in middle of the screen, on top of
 * everything else. It is shown for as long as it is rendered.
 */
export function Dialog({
    onClose,
    role = 'dialog',
    labelledBy,
    describedBy,
    className,
    children,
}: DialogProps) {
    const panelRef = useRef<HTMLDivElement>(null);

    // Latest callback for the listener below, which is only registered once
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    useEffect(() => {
        const handleEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onCloseRef.current?.();
            }
        };
        document.addEventListener('keydown', handleEscape);
        // Content behind the dialog shouldn't scroll
        document.body.style.overflow = 'hidden';
        return () => {
            document.removeEventListener('keydown', handleEscape);
            document.body.style.overflow = '';
        };
    }, []);

    // Move focus into the dialog, unless something in it took focus already
    useEffect(() => {
        const panel = panelRef.current;
        if (panel && !panel.contains(document.activeElement)) {
            panel.focus();
        }
    }, []);

    return createPortal(
        // biome-ignore lint/a11y/noStaticElementInteractions: backdrop click-to-close is intentional
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-scrim"
            onClick={(event) => {
                if (event.target === event.currentTarget) {
                    onClose?.();
                }
            }}
            onKeyDown={() => {}}
            role="presentation"
        >
            {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: both roles this can have support aria-modal */}
            <div
                ref={panelRef}
                className={cn(
                    'w-full mx-4 bg-surface-raised text-fg rounded-container border border-line shadow-dialog focus:outline-none',
                    className,
                )}
                role={role}
                aria-modal="true"
                aria-labelledby={labelledBy}
                aria-describedby={describedBy}
                tabIndex={-1}
            >
                {children}
            </div>
        </div>,
        document.body,
    );
}

export function DialogTitle({
    id,
    children,
}: {
    id: string;
    children: ReactNode;
}) {
    return (
        <h2 id={id} className="text-lg font-semibold text-fg">
            {children}
        </h2>
    );
}

/**
 * Row of buttons at bottom of a dialog.
 */
export function DialogActions({ children }: { children: ReactNode }) {
    return <div className="mt-section flex justify-end gap-2">{children}</div>;
}
