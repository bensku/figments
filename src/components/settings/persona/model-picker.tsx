import { useRow } from '@bensku/y-query-react';
import { ChevronDown, Search, Star } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type * as Y from 'yjs';
import { fieldClass } from '@/components/ui/input';
import { PrivacyBadge } from '@/components/ui/privacy-badge';
import { RegionBadge } from '@/components/ui/region-badge';
import { FLOATING_PANEL } from '@/components/ui/styles';
import { VendorIcon } from '@/components/ui/vendor-icon';
import type { ModelPrivacy } from '@/config/schema';
import type { Model } from '@/context/instance';
import { useOptionalUser } from '@/context/user';
import { meetsPrivacy, resolveMinPrivacy } from '@/llm/privacy';
import { UserSettingsTable, updateUserSettings } from '@/tables/user';
import { cn } from '@/utils/cn';

interface ModelPickerProps {
    id?: string;
    models: Model[];
    value: string;
    onChange: (value: string) => void;
    disabled?: boolean;
}

/**
 * Searchable model picker. If user is logged in, they can also star models
 * to keep them on top of the list, and models that don't meet their minimum
 * privacy level are grayed out.
 */
export function ModelPicker(props: ModelPickerProps) {
    const userDoc = useOptionalUser()?.userDoc;
    return userDoc ? (
        <ModelPickerWithFavorites {...props} userDoc={userDoc} />
    ) : (
        <ModelPickerView {...props} />
    );
}

function ModelPickerWithFavorites({
    userDoc,
    ...props
}: ModelPickerProps & { userDoc: Y.Doc }) {
    const settings = useRow(userDoc, UserSettingsTable, 'settings', 'content');
    const favorites = settings?.favoriteModels ?? [];

    const toggleFavorite = (modelId: string) => {
        updateUserSettings(userDoc, {
            favoriteModels: favorites.includes(modelId)
                ? favorites.filter((id) => id !== modelId)
                : [...favorites, modelId],
        });
    };

    return (
        <ModelPickerView
            {...props}
            favorites={favorites}
            onToggleFavorite={toggleFavorite}
            minPrivacy={resolveMinPrivacy(settings?.minPrivacy)}
        />
    );
}

interface ModelPickerViewProps extends ModelPickerProps {
    favorites?: string[];
    onToggleFavorite?: (modelId: string) => void;
    /**
     * Least private level that user allows. Other models can't be picked.
     */
    minPrivacy?: ModelPrivacy;
}

/**
 * Approximate height of open picker: search field and list of models.
 */
const DROPDOWN_HEIGHT = 340;

const BELOW_MIN_PRIVACY =
    "Can't be used: below your minimum privacy level (see general settings)";

function ModelPickerView({
    id,
    models,
    value,
    onChange,
    disabled = false,
    favorites,
    onToggleFavorite,
    minPrivacy,
}: ModelPickerViewProps) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [highlighted, setHighlighted] = useState(0);
    const [openUpward, setOpenUpward] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);
    const itemRefs = useRef<Map<string, HTMLLIElement>>(new Map());

    const favoriteSet = useMemo(() => new Set(favorites), [favorites]);

    const isAllowed = (model: Model) => meetsPrivacy(model.privacy, minPrivacy);

    // Models matching search terms; usable models first, then favorites
    // first within both groups
    const visible = useMemo(() => {
        const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
        const matches = models.filter((model) => {
            const haystack = `${model.displayName} ${model.id}`.toLowerCase();
            return terms.every((term) => haystack.includes(term));
        });
        const rank = (model: Model) =>
            (meetsPrivacy(model.privacy, minPrivacy) ? 0 : 2) +
            (favoriteSet.has(model.id) ? 0 : 1);
        // Stable sort keeps instance's order within each group
        return matches.sort((a, b) => rank(a) - rank(b));
    }, [models, query, favoriteSet, minPrivacy]);

    const selected = models.find((model) => model.id === value);

    const openPicker = () => {
        // Open upward if the list doesn't fit below, but does fit better above
        const rect = containerRef.current?.getBoundingClientRect();
        if (rect) {
            const spaceBelow = window.innerHeight - rect.bottom;
            setOpenUpward(
                spaceBelow < DROPDOWN_HEIGHT && rect.top > spaceBelow,
            );
        }
        setQuery('');
        setOpen(true);
    };

    const select = (model: Model) => {
        if (!isAllowed(model)) {
            return;
        }
        onChange(model.id);
        setOpen(false);
    };

    // When opened or search changes, highlight current model if visible
    useEffect(() => {
        if (open) {
            setHighlighted(
                Math.max(
                    0,
                    visible.findIndex((model) => model.id === value),
                ),
            );
        }
    }, [open, visible, value]);

    useEffect(() => {
        const model = visible[highlighted];
        if (model) {
            itemRefs.current
                .get(model.id)
                ?.scrollIntoView({ block: 'nearest' });
        }
    }, [highlighted, visible]);

    useEffect(() => {
        if (!open) {
            return;
        }
        const handleClickOutside = (event: MouseEvent) => {
            if (!containerRef.current?.contains(event.target as Node)) {
                setOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () =>
            document.removeEventListener('mousedown', handleClickOutside);
    }, [open]);

    const handleKeyDown = (event: React.KeyboardEvent) => {
        switch (event.key) {
            case 'ArrowDown':
                event.preventDefault();
                setHighlighted((i) => Math.min(i + 1, visible.length - 1));
                break;
            case 'ArrowUp':
                event.preventDefault();
                setHighlighted((i) => Math.max(i - 1, 0));
                break;
            case 'Enter': {
                event.preventDefault(); // Don't submit the form
                const model = visible[highlighted];
                if (model) {
                    select(model);
                }
                break;
            }
            case 'Escape':
                // Close only the picker, not the modal it is in
                event.stopPropagation();
                setOpen(false);
                break;
        }
    };

    return (
        <div ref={containerRef} className="relative">
            <button
                id={id}
                type="button"
                onClick={() => (open ? setOpen(false) : openPicker())}
                disabled={disabled}
                className={cn(
                    'w-full flex items-center gap-2 text-left',
                    fieldClass(),
                )}
            >
                {selected && <VendorIcon vendor={selected.vendor} />}
                <span
                    title={
                        selected && !isAllowed(selected)
                            ? BELOW_MIN_PRIVACY
                            : undefined
                    }
                    className={cn(
                        'flex-1 truncate',
                        (!selected || !isAllowed(selected)) && 'text-fg-subtle',
                    )}
                >
                    {selected
                        ? selected.displayName
                        : value
                          ? `${value} (unavailable)`
                          : 'Select a model'}
                </span>
                {selected && <RegionBadge region={selected.region} />}
                {selected && (
                    <PrivacyBadge privacy={selected.privacy} compact />
                )}
                <ChevronDown className="w-4 h-4 text-fg-subtle shrink-0" />
            </button>

            {open && (
                <div
                    className={cn(
                        'absolute right-0 z-50 w-[max(100%,22rem)]',
                        openUpward ? 'bottom-full mb-1' : 'top-full mt-1',
                        FLOATING_PANEL,
                    )}
                >
                    <div className="flex items-center gap-2 px-control-x py-2 border-b border-line">
                        <Search className="w-4 h-4 text-fg-subtle shrink-0" />
                        <input
                            // biome-ignore lint/a11y/noAutofocus: picker was opened to search
                            autoFocus
                            type="text"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            onKeyDown={handleKeyDown}
                            placeholder="Search models..."
                            className="flex-1 text-sm bg-transparent placeholder:text-fg-subtle focus:outline-none"
                        />
                    </div>
                    <div className="max-h-72 overflow-y-auto py-1">
                        {visible.length === 0 && (
                            <div className="px-control-x py-2 text-sm text-fg-muted">
                                No models found
                            </div>
                        )}
                        <ul>
                            {visible.map((model, index) => {
                                const isFavorite = favoriteSet.has(model.id);
                                const allowed = isAllowed(model);
                                return (
                                    <li
                                        key={model.id}
                                        ref={(el) => {
                                            if (el) {
                                                itemRefs.current.set(
                                                    model.id,
                                                    el,
                                                );
                                            } else {
                                                itemRefs.current.delete(
                                                    model.id,
                                                );
                                            }
                                        }}
                                        onMouseEnter={() =>
                                            setHighlighted(index)
                                        }
                                        className={cn(
                                            'flex items-center mx-1 rounded-inner',
                                            index === highlighted && 'bg-hover',
                                        )}
                                    >
                                        {onToggleFavorite && (
                                            <button
                                                type="button"
                                                tabIndex={-1}
                                                onClick={() =>
                                                    onToggleFavorite(model.id)
                                                }
                                                title={
                                                    isFavorite
                                                        ? 'Remove from favorites'
                                                        : 'Add to favorites'
                                                }
                                                className="p-2 shrink-0"
                                            >
                                                <Star
                                                    className={cn(
                                                        'w-4 h-4',
                                                        isFavorite
                                                            ? 'fill-warning-fg text-warning-fg'
                                                            : 'text-fg-subtle hover:text-fg',
                                                    )}
                                                />
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            tabIndex={-1}
                                            onClick={() => select(model)}
                                            disabled={!allowed}
                                            title={
                                                allowed
                                                    ? undefined
                                                    : BELOW_MIN_PRIVACY
                                            }
                                            className={cn(
                                                'flex-1 min-w-0 flex items-center gap-2.5 py-1.5 pr-2 text-left',
                                                !onToggleFavorite && 'pl-2',
                                                !allowed &&
                                                    'opacity-50 grayscale cursor-not-allowed',
                                            )}
                                        >
                                            <VendorIcon vendor={model.vendor} />
                                            <div className="min-w-0 flex-1">
                                                <div
                                                    className={cn(
                                                        'text-sm truncate',
                                                        model.id === value &&
                                                            'font-medium text-accent-fg',
                                                    )}
                                                >
                                                    {model.displayName}
                                                </div>
                                                <div className="text-xs text-fg-subtle truncate">
                                                    {model.id}
                                                </div>
                                            </div>
                                            <RegionBadge
                                                region={model.region}
                                            />
                                            <PrivacyBadge
                                                privacy={model.privacy}
                                                compact
                                            />
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                </div>
            )}
        </div>
    );
}
