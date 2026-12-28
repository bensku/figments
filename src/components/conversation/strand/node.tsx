import { eq, upsert } from '@bensku/y-query';
import { useQuery, useRow } from '@bensku/y-query-react';
import { Crosshair, Pencil, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import {
    sourceBadgeColors,
    sourceLabels,
} from '@/components/settings/persona/constants';
import { Badge } from '@/components/ui/badge';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { IconButton } from '@/components/ui/icon-button';
import { PersonaDot } from '@/components/ui/persona-dot';
import { FLOATING_PANEL, MENU_ITEM } from '@/components/ui/styles';
import { useSpace, useSpaceDoc } from '@/context/space';
import { useAvailablePersonas } from '@/hooks/useAvailablePersonas';
import { usePersona } from '@/hooks/usePersonas';
import { sendMessage } from '@/sync/hocuspocus';
import { deleteNodeWithDescendants, NodeTable } from '@/tables/node';
import { authorColor } from '@/utils/colors';
import { MessageEditor } from './editor';
import { NodeFragmentList } from './fragment-list';
import { NodeMetricsFooter } from './metrics';

interface StrandNodeProps {
    id: string;
    selected: boolean;
    focused: boolean;
    selectNode: (id: string | null) => void;
    focusNode: (id: string | null) => void;
}

export const StrandNode = memo(function StrandNode({
    id,
    selected,
    focused,
    selectNode,
    focusNode,
}: StrandNodeProps) {
    const doc = useSpaceDoc();
    const { provider, readOnly } = useSpace();
    const node = useRow(doc, NodeTable, id, 'content');
    const persona = usePersona(node?.author);
    const [isHovered, setIsHovered] = useState(false);
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [showRegenerateConfirm, setShowRegenerateConfirm] = useState(false);
    const [showPersonaPicker, setShowPersonaPicker] = useState(false);
    const [isEditing, setIsEditing] = useState(false);

    // Get available personas for generate reply
    const { allPersonasWithSource } = useAvailablePersonas(doc);

    // Check if node has children (for showing "generate reply" on user messages)
    const children = useQuery(
        doc,
        NodeTable,
        () => eq('parentId', id),
        [id],
        'content',
    );
    const hasChildren = children.length > 0;

    if (!node) {
        return null;
    }

    const isUser = node.role === 'user';
    const isLlm = node.role === 'llm';
    const canRegenerate = isLlm && provider !== null && !readOnly;
    const canGenerateReply =
        isUser && !hasChildren && provider !== null && !readOnly;
    const canEdit = isUser && provider !== null && !readOnly;

    const handleGenerateReply = (personaKey: string) => {
        if (!provider) return;

        // Create LLM node as child
        const replyKey = crypto.randomUUID();
        upsert(doc, NodeTable, {
            key: replyKey,
            parentId: id,
            role: 'llm',
            createdAt: Date.now(),
            author: personaKey,
            summary: '',
            completed: false,
        });

        // Request generation
        sendMessage(provider, {
            type: 'generate',
            node: replyKey,
            role: 'main',
            force: false,
        });

        // Focus on the new reply
        focusNode(replyKey);
        setShowPersonaPicker(false);
    };

    const handleRegenerate = () => {
        if (!provider) return;
        sendMessage(provider, {
            type: 'generate',
            node: id,
            role: 'main',
            force: true,
        });
    };

    const handleRegenerateClick = () => {
        // If still generating, ask for confirmation (might be stuck or active)
        if (!node.completed) {
            setShowRegenerateConfirm(true);
        } else {
            handleRegenerate();
        }
    };

    const handleDelete = () => {
        const parentId = deleteNodeWithDescendants(doc, id);
        // Navigate to parent after deletion
        focusNode(parentId);
        setShowDeleteConfirm(false);
    };

    return (
        // biome-ignore lint/a11y/noStaticElementInteractions: Hover tracking only
        <div
            className="relative"
            style={authorColor(isUser, node.author)}
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
        >
            {/* Main message content, or editor in its place */}
            {isEditing ? (
                <MessageEditor
                    nodeId={id}
                    onClose={() => setIsEditing(false)}
                    focusNode={focusNode}
                />
            ) : (
                // biome-ignore lint/a11y/useSemanticElements: Contains nested interactive elements
                <div
                    role="button"
                    tabIndex={0}
                    onClick={() => selectNode(id)}
                    onDoubleClick={() => focusNode(id)}
                    onKeyDown={(e) => {
                        // Links and buttons in the message have their own use
                        if (e.target !== e.currentTarget) {
                            return;
                        }
                        if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            selectNode(id);
                        }
                    }}
                    className={`min-w-0 py-2 text-left rounded-inner transition-colors ${
                        selected
                            ? 'border-l-4 border-tint-solid pl-3'
                            : focused
                              ? 'border-l-2 border-dashed border-tint-solid/50 pl-3.5'
                              : 'hover:bg-hover cursor-pointer pl-4'
                    }`}
                >
                    {/* Header: role label + streaming indicator */}
                    <div className="flex items-center gap-2 mb-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-tint-fg">
                            <span className="w-1.5 h-1.5 rounded-full bg-tint-solid" />
                            {isUser ? 'You' : persona?.title || 'Assistant'}
                        </span>
                        {!node.completed && (
                            <span className="flex items-center gap-1 text-xs text-fg-subtle">
                                <span className="animate-pulse text-tint-solid">
                                    ●
                                </span>
                                typing
                            </span>
                        )}
                    </div>

                    {/* Message content */}
                    <NodeFragmentList nodeId={id} />

                    {/* Generation timing metrics, only on completed LLM nodes */}
                    {isLlm && node.completed && (
                        <NodeMetricsFooter nodeId={id} />
                    )}
                </div>
            )}

            {/* Action buttons - appear on hover, positioned absolutely */}
            {isHovered && !isEditing && (
                <div className="absolute top-2 right-2 flex gap-1">
                    {/* Edit button - user messages only */}
                    {canEdit && (
                        <IconButton
                            variant="raised"
                            tone="accent"
                            label="Edit message"
                            onClick={(e) => {
                                e.stopPropagation();
                                setIsEditing(true);
                            }}
                        >
                            <Pencil className="w-4 h-4" aria-hidden="true" />
                        </IconButton>
                    )}
                    {/* Generate reply button - user messages with no children only */}
                    {canGenerateReply && (
                        <div className="relative">
                            <IconButton
                                variant="raised"
                                tone="accent"
                                label="Generate reply"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setShowPersonaPicker(!showPersonaPicker);
                                }}
                            >
                                <Sparkles
                                    className="w-4 h-4"
                                    aria-hidden="true"
                                />
                            </IconButton>
                            {/* Persona picker dropdown */}
                            {showPersonaPicker && (
                                <PersonaPicker
                                    personas={allPersonasWithSource}
                                    onSelect={handleGenerateReply}
                                    onClose={() => setShowPersonaPicker(false)}
                                />
                            )}
                        </div>
                    )}
                    {/* Regenerate button - LLM messages only */}
                    {canRegenerate && (
                        <IconButton
                            variant="raised"
                            tone="accent"
                            label="Regenerate response"
                            onClick={(e) => {
                                e.stopPropagation();
                                handleRegenerateClick();
                            }}
                        >
                            <RefreshCw className="w-4 h-4" aria-hidden="true" />
                        </IconButton>
                    )}
                    {/* Delete button */}
                    {!readOnly && (
                        <IconButton
                            variant="raised"
                            tone="danger"
                            label="Delete message"
                            onClick={(e) => {
                                e.stopPropagation();
                                setShowDeleteConfirm(true);
                            }}
                        >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </IconButton>
                    )}
                    {/* Focus button */}
                    <IconButton
                        variant="raised"
                        tone="accent"
                        label="Focus on this branch"
                        onClick={(e) => {
                            e.stopPropagation();
                            focusNode(id);
                        }}
                    >
                        <Crosshair className="w-4 h-4" aria-hidden="true" />
                    </IconButton>
                </div>
            )}

            {/* Delete confirmation dialog */}
            <ConfirmDialog
                isOpen={showDeleteConfirm}
                onConfirm={handleDelete}
                onCancel={() => setShowDeleteConfirm(false)}
                title="Delete message?"
                message="This will permanently delete this message and all replies."
                confirmLabel="Delete"
                confirmVariant="danger"
            />

            {/* Regenerate confirmation dialog (for stuck/in-progress messages) */}
            <ConfirmDialog
                isOpen={showRegenerateConfirm}
                onConfirm={() => {
                    handleRegenerate();
                    setShowRegenerateConfirm(false);
                }}
                onCancel={() => setShowRegenerateConfirm(false)}
                title="Regenerate message?"
                message="This message appears to still be generating. Regenerating will restart the generation from scratch."
                confirmLabel="Regenerate"
                confirmVariant="primary"
            />
        </div>
    );
});

/**
 * Dropdown picker for selecting a persona to generate a reply.
 */
function PersonaPicker({
    personas,
    onSelect,
    onClose,
}: {
    personas: { persona: { key: string; title: string }; source: string }[];
    onSelect: (personaKey: string) => void;
    onClose: () => void;
}) {
    const dropdownRef = useRef<HTMLDivElement>(null);

    // Close on click outside
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (
                dropdownRef.current &&
                !dropdownRef.current.contains(e.target as Node)
            ) {
                onClose();
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () =>
            document.removeEventListener('mousedown', handleClickOutside);
    }, [onClose]);

    // Close on escape
    useEffect(() => {
        const handleEscape = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                onClose();
            }
        };
        document.addEventListener('keydown', handleEscape);
        return () => document.removeEventListener('keydown', handleEscape);
    }, [onClose]);

    return (
        <div
            ref={dropdownRef}
            className={`absolute right-0 top-full mt-1 w-56 p-1 z-20 ${FLOATING_PANEL}`}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={() => {}}
            role="menu"
        >
            <div className="px-control-x py-1.5 text-xs font-medium text-fg-muted">
                Generate reply with...
            </div>
            {personas.length === 0 ? (
                <div className="px-control-x py-2 text-sm text-fg-muted">
                    No personas available
                </div>
            ) : (
                personas.map(({ persona, source }) => (
                    <button
                        key={persona.key}
                        type="button"
                        onClick={() => onSelect(persona.key)}
                        className={`${MENU_ITEM} text-fg hover:bg-hover`}
                        role="menuitem"
                    >
                        <PersonaDot persona={persona.key} />
                        <span className="font-medium truncate flex-1">
                            {persona.title || persona.key}
                        </span>
                        <Badge
                            color={
                                sourceBadgeColors[
                                    source as keyof typeof sourceBadgeColors
                                ]
                            }
                        >
                            {sourceLabels[
                                source as keyof typeof sourceLabels
                            ] ?? source}
                        </Badge>
                    </button>
                ))
            )}
        </div>
    );
}
