import { X } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { Dialog, DialogTitle } from './dialog';
import { IconButton } from './icon-button';

interface ModalProps {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    children: ReactNode;
    size?: 'sm' | 'md' | 'lg' | 'xl';
}

const sizeClasses = {
    sm: 'max-w-md',
    md: 'max-w-lg',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
};

/**
 * Large dialog with a title bar, for content that user works with for a
 * while.
 */
export function Modal({
    isOpen,
    onClose,
    title,
    children,
    size = 'lg',
}: ModalProps) {
    const titleId = useId();
    if (!isOpen) return null;

    return (
        <Dialog
            onClose={onClose}
            labelledBy={titleId}
            className={`${sizeClasses[size]} animate-scale-in h-[70vh] max-h-[90vh] flex flex-col`}
        >
            <div className="flex items-center justify-between pl-panel pr-2 py-2 border-b border-line">
                <DialogTitle id={titleId}>{title}</DialogTitle>
                <IconButton label="Close" onClick={onClose}>
                    <X className="w-5 h-5" aria-hidden="true" />
                </IconButton>
            </div>
            <div className="flex-1 min-h-0">{children}</div>
        </Dialog>
    );
}
