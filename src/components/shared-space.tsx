import { Eye } from 'lucide-react';
import type { ReactNode } from 'react';
import { useSpace } from '@/context/space';
import { ConversationView } from './conversation';

interface SharedSpaceProps {
    initialFocusedNode: string | null;
    onFocusChange: (nodeId: string | null) => void;
    /**
     * What was shared, for the header.
     */
    label?: string;
}

/**
 * Minimal viewer for shared spaces. No sidebar, just a header
 * with a read-only indicator and the conversation view.
 */
export function SharedSpace({
    initialFocusedNode,
    onFocusChange,
    label = 'Shared space',
}: SharedSpaceProps) {
    const { spaceDoc, readOnly, denied } = useSpace();

    if (denied) {
        return (
            <SharedMessage>
                This link doesn't work anymore. It may have been revoked.
            </SharedMessage>
        );
    }
    if (!spaceDoc) {
        return <SharedMessage>Loading shared space...</SharedMessage>;
    }

    return (
        <div className="flex flex-col h-full">
            <SharedHeader label={label} readOnly={readOnly} />
            <div className="flex-1 overflow-hidden">
                <ConversationView
                    initialFocusedNode={initialFocusedNode}
                    onFocusChange={onFocusChange}
                />
            </div>
        </div>
    );
}

/**
 * Header of shared views.
 */
export function SharedHeader({
    label,
    readOnly,
}: {
    label: string;
    readOnly: boolean;
}) {
    return (
        <div className="h-14 border-b border-gray-200 bg-white shrink-0">
            <div className="max-w-6xl mx-auto px-4 lg:px-8 h-full">
                <div className="flex h-full items-center justify-between">
                    <div className="flex items-center gap-2 text-sm text-gray-600">
                        <span className="font-semibold text-gray-800">
                            Figments
                        </span>
                        <span className="text-gray-300">|</span>
                        <span>{label}</span>
                    </div>
                    {readOnly && (
                        <div className="flex items-center gap-1.5 text-xs text-gray-500 bg-gray-100 px-2.5 py-1 rounded-full">
                            <Eye className="w-3.5 h-3.5" />
                            Read-only
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

/**
 * Centered message in place of shared content.
 */
export function SharedMessage({ children }: { children: ReactNode }) {
    return (
        <div className="h-full flex items-center justify-center text-gray-400">
            {children}
        </div>
    );
}
