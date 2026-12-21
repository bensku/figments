import { TriangleAlert } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { Button } from './button';
import { Dialog, DialogTitle } from './dialog';

interface DemoWarningDialogProps {
    isOpen: boolean;
    onAccept: () => void;
}

export function DemoWarningDialog({
    isOpen,
    onAccept,
}: DemoWarningDialogProps) {
    const buttonRef = useRef<HTMLButtonElement>(null);
    const titleId = useId();
    const descriptionId = useId();

    // Focus the button when dialog opens
    useEffect(() => {
        if (isOpen && buttonRef.current) {
            buttonRef.current.focus();
        }
    }, [isOpen]);

    if (!isOpen) return null;

    return (
        <Dialog
            role="alertdialog"
            labelledBy={titleId}
            describedBy={descriptionId}
            className="max-w-md p-panel"
        >
            <div className="flex items-center gap-3 mb-4">
                <div className="shrink-0 size-10 rounded-full bg-warning-subtle text-warning-fg flex items-center justify-center">
                    <TriangleAlert className="w-5 h-5" aria-hidden="true" />
                </div>
                <DialogTitle id={titleId}>Demo Instance</DialogTitle>
            </div>

            <div id={descriptionId} className="space-y-3 mb-6">
                <p className="text-sm text-fg-muted">
                    You are about to access a <strong>demo instance</strong> of
                    Figments.
                </p>
                <ul className="text-sm text-fg-muted list-disc list-inside space-y-1">
                    <li>
                        <strong>
                            Do not enter any confidential information!
                        </strong>
                    </li>
                    <li>
                        Data may be deleted or reset at any time without notice.
                    </li>
                    <li>
                        Your demo session will expire in{' '}
                        <strong>30 days</strong>.
                    </li>
                </ul>
            </div>

            <Button
                ref={buttonRef}
                variant="primary"
                onClick={onAccept}
                className="w-full"
            >
                I understand, continue
            </Button>
        </Dialog>
    );
}
