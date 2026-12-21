import type { Row } from '@bensku/y-query';
import { usePersona } from '@/hooks/usePersonas';
import type { NodeTable } from '@/tables/node';
import { cn } from '@/utils/cn';
import { authorColor } from '@/utils/colors';

interface TimelineMarkerProps {
    node: Row<typeof NodeTable>;
    hasSiblings: boolean;
    isLast: boolean;
    isSelected: boolean;
}

export function TimelineMarker({
    node,
    hasSiblings,
    isLast,
    isSelected,
}: TimelineMarkerProps) {
    const isUser = node.role === 'user';
    // Selected marker has a ring around it; what is behind the marker shows
    // between them
    const marker = cn(
        'bg-tint-solid',
        isSelected && 'outline-2 outline-offset-2 outline-tint-solid',
    );

    return (
        <div className="relative h-full w-full flex justify-center">
            {/* The marker - positioned at top */}
            <div
                className="absolute top-0 left-1/2 -translate-x-1/2 z-10"
                style={authorColor(isUser, node.author)}
            >
                {hasSiblings ? (
                    // Diamond marker for nodes with siblings
                    <div className={cn('w-3 h-3 rotate-45', marker)} />
                ) : (
                    // Dot marker for regular nodes
                    <div className={cn('w-2 h-2 rounded-full', marker)} />
                )}
            </div>

            {/* Line extending from marker to bottom */}
            {!isLast && (
                <div className="absolute top-3 bottom-0 left-1/2 w-0.5 -translate-x-1/2 bg-line-strong" />
            )}
        </div>
    );
}

interface TimelineAlternativesProps {
    siblings: Row<typeof NodeTable>[];
    selectNode: (id: string) => void;
}

export function TimelineAlternatives({
    siblings,
    selectNode,
}: TimelineAlternativesProps) {
    if (siblings.length === 0) {
        return null;
    }

    return (
        <div className="space-y-1.5 pl-2">
            {siblings.map((sibling) => (
                <AlternativeCard
                    key={sibling.key}
                    sibling={sibling}
                    onClick={() => selectNode(sibling.key)}
                />
            ))}
        </div>
    );
}

/**
 * Card component for displaying an alternative sibling node.
 * Uses usePersona hook to resolve persona display names.
 */
function AlternativeCard({
    sibling,
    onClick,
}: {
    sibling: Row<typeof NodeTable>;
    onClick: () => void;
}) {
    const persona = usePersona(sibling.author);
    const isUser = sibling.role === 'user';

    return (
        <button
            type="button"
            onClick={onClick}
            className="w-full px-2 py-1.5 text-left text-xs rounded-control border border-line hover:border-line-strong hover:bg-hover transition-colors focus-visible:focus-ring"
            style={authorColor(isUser, sibling.author)}
        >
            <div className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full flex-shrink-0 bg-tint-solid" />
                <span className="text-tint-fg font-medium truncate">
                    {isUser ? 'You' : persona?.title || 'Assistant'}
                </span>
            </div>
            <div className="text-fg-muted truncate mt-0.5 pl-3">
                {sibling.summary || 'No summary'}
            </div>
        </button>
    );
}
