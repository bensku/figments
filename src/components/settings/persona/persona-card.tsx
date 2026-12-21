import {
    AlertCircle,
    Check,
    Copy,
    Download,
    MoreVertical,
    RefreshCw,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Dropdown, DropdownItem } from '@/components/ui/dropdown';
import { IconButton } from '@/components/ui/icon-button';
import { PersonaDot } from '@/components/ui/persona-dot';
import type { Persona } from '@/tables/persona';
import { sourceBadgeColors, sourceLabels } from './constants';

export type PersonaSource = 'instance' | 'project' | 'space';

interface PersonaCardProps {
    persona: Persona;
    source: PersonaSource;
    onEdit?: () => void;
    onDelete?: () => void;
    onClone?: () => void;
    onImport?: () => void;
    isSyncedToSpace?: boolean;
    isOutdated?: boolean;
    canImport?: boolean;
}

export function PersonaCard({
    persona,
    source,
    onEdit,
    onDelete,
    onClone,
    onImport,
    isSyncedToSpace,
    isOutdated,
    canImport,
}: PersonaCardProps) {
    const handleCardClick = (e: React.MouseEvent) => {
        // Only trigger edit if the click was on the card itself, not on action buttons
        if (
            e.target === e.currentTarget ||
            !(e.target as HTMLElement).closest('button')
        ) {
            onEdit?.();
        }
    };

    return (
        <Card
            interactive
            className="relative flex items-center justify-between cursor-pointer w-full"
            onClick={handleCardClick}
            role="group"
        >
            <div className="flex items-center gap-3 min-w-0 flex-1 pointer-events-none">
                <div className="flex-1 min-w-0 overflow-hidden">
                    <div className="flex items-center gap-2 min-w-0">
                        <PersonaDot persona={persona.key} className="size-2" />
                        <span className="font-medium text-fg truncate min-w-0">
                            {persona.title}
                        </span>
                        <Badge color={sourceBadgeColors[source]}>
                            {sourceLabels[source]}
                        </Badge>
                        {source === 'project' && isSyncedToSpace && (
                            <span className="pointer-events-auto flex-shrink-0">
                                {isOutdated ? (
                                    <span
                                        title="Out of sync - import to update"
                                        className="text-danger-fg"
                                    >
                                        <AlertCircle
                                            width="14"
                                            height="14"
                                            aria-hidden="true"
                                        />
                                    </span>
                                ) : persona.importByDefault ? (
                                    <span
                                        title="Auto-sync enabled"
                                        className="text-success-fg"
                                    >
                                        <RefreshCw
                                            width="14"
                                            height="14"
                                            aria-hidden="true"
                                        />
                                    </span>
                                ) : (
                                    <span
                                        title="Synced to space"
                                        className="text-success-fg"
                                    >
                                        <Check
                                            width="14"
                                            height="14"
                                            aria-hidden="true"
                                        />
                                    </span>
                                )}
                            </span>
                        )}
                    </div>
                    {persona.systemPrompt && (
                        <p className="text-sm text-fg-muted line-clamp-2 min-w-0 mt-0.5">
                            {persona.systemPrompt}
                        </p>
                    )}
                </div>
            </div>

            <div className="flex items-center gap-1 pointer-events-auto flex-shrink-0">
                {onImport && canImport && (
                    <IconButton
                        label="Import to Space"
                        tone="accent"
                        onClick={onImport}
                    >
                        <Download width="16" height="16" aria-hidden="true" />
                    </IconButton>
                )}
                {onClone && (
                    <IconButton
                        label="Clone preset"
                        title="Clone"
                        onClick={onClone}
                    >
                        <Copy width="16" height="16" aria-hidden="true" />
                    </IconButton>
                )}
                {onDelete && (
                    <Dropdown
                        trigger={
                            <IconButton label="More actions">
                                <MoreVertical
                                    width="16"
                                    height="16"
                                    aria-hidden="true"
                                />
                            </IconButton>
                        }
                        align="right"
                    >
                        <DropdownItem onClick={onDelete} destructive>
                            {source === 'project' && isSyncedToSpace
                                ? 'Unlink from Space'
                                : 'Delete'}
                        </DropdownItem>
                    </Dropdown>
                )}
            </div>
        </Card>
    );
}
