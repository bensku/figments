import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconButton } from '@/components/ui/icon-button';
import { cn } from '@/utils/cn';
import { SPACING } from './styles';

/**
 * Header bar of a settings pane, optionally with a back button.
 */
export function PaneHeader({
    title,
    onBack,
}: {
    title: string;
    onBack?: () => void;
}) {
    return (
        <div
            className={cn(
                SPACING.HEADER,
                'border-b border-line flex items-center gap-2 shrink-0',
            )}
        >
            {onBack && (
                <IconButton
                    label="Back to list"
                    size="sm"
                    onClick={onBack}
                    className="-ml-1"
                >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                </IconButton>
            )}
            <h3 className="text-sm font-medium text-fg">{title}</h3>
        </div>
    );
}

/**
 * Scrolling content area of a settings pane. Its children should be
 * {@link SettingsSection}s, which are separated by dividers.
 */
export function PaneContent({ children }: { children: ReactNode }) {
    return (
        <div
            className={cn(
                SPACING.CONTENT,
                'flex-1 min-h-0 overflow-y-auto overflow-x-hidden divide-y divide-line',
            )}
        >
            {children}
        </div>
    );
}

/**
 * Action bar at bottom of a settings pane.
 */
export function PaneFooter({ children }: { children: ReactNode }) {
    return (
        <div
            className={cn(
                SPACING.FOOTER,
                'flex justify-end gap-2 border-t border-line shrink-0',
            )}
        >
            {children}
        </div>
    );
}

/**
 * Group of related settings, separated from other sections by a divider.
 */
export function SettingsSection({
    title,
    children,
}: {
    title?: string;
    children: ReactNode;
}) {
    return (
        <section className="py-stack first:pt-0 last:pb-0">
            {title && (
                <h4 className="text-sm font-semibold text-fg mb-2">{title}</h4>
            )}
            <div className={SPACING.SECTION_GAP}>{children}</div>
        </section>
    );
}
