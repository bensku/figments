import { ChevronRight, Search } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox, TextInput } from '@/components/ui/input';
import { cn } from '@/utils/cn';

export interface PickerItem {
    id: string;
    name: string;
    description: string;
    checked: boolean;
    /**
     * Item is in use even though it is not checked, e.g. a tool that is
     * enabled by a skill. Counts as selected when filtering.
     */
    implied?: boolean;
    /**
     * Short notes shown at the end of the row.
     */
    badges?: { label: string; title?: string }[];
    /**
     * Additional text that search should match.
     */
    keywords?: string[];
    /**
     * Content shown below the description when the row is expanded.
     */
    details?: ReactNode;
    /**
     * Expands the row when the item is checked, for items that have options
     * the user probably wants to see.
     */
    expandOnCheck?: boolean;
}

interface PickerListProps {
    /**
     * Prefix for element ids; must be unique on the page.
     */
    id: string;
    items: PickerItem[];
    onToggle: (id: string, checked: boolean) => void;
    isReadOnly: boolean;
    /**
     * What the items are called, in plural; used in placeholder texts.
     */
    noun: string;
}

/**
 * Compact list of things that can be selected. Each item takes one line until
 * it is expanded, and long lists can be searched and scrolled.
 */
export function PickerList({
    id,
    items,
    onToggle,
    isReadOnly,
    noun,
}: PickerListProps) {
    const [query, setQuery] = useState('');
    const [selectedOnly, setSelectedOnly] = useState(false);
    const [expanded, setExpanded] = useState<Set<string>>(new Set());

    const setItemExpanded = (itemId: string, open: boolean) => {
        setExpanded((prev) => {
            const next = new Set(prev);
            if (open) {
                next.add(itemId);
            } else {
                next.delete(itemId);
            }
            return next;
        });
    };

    const isSelected = (item: PickerItem) =>
        item.checked || (item.implied ?? false);
    const selectedCount = items.filter(isSelected).length;

    const needle = query.trim().toLowerCase();
    const visible = items.filter((item) => {
        if (selectedOnly && !isSelected(item)) {
            return false;
        }
        if (!needle) {
            return true;
        }
        return [item.name, item.description, ...(item.keywords ?? [])].some(
            (text) => text.toLowerCase().includes(needle),
        );
    });

    return (
        <div className="space-y-1.5">
            <div className="flex items-center gap-2">
                <TextInput
                    type="search"
                    size="sm"
                    icon={<Search className="w-full h-full" />}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={`Search ${items.length} ${noun}...`}
                    aria-label={`Search ${noun}`}
                    className="flex-1"
                />
                <Button
                    size="sm"
                    aria-pressed={selectedOnly}
                    onClick={() => setSelectedOnly(!selectedOnly)}
                >
                    {selectedCount} selected
                </Button>
            </div>

            <div className="border border-line rounded-control divide-y divide-line max-h-72 overflow-y-auto">
                {visible.length === 0 && (
                    <p className="px-2 py-3 text-xs text-fg-subtle text-center">
                        {selectedOnly && !needle
                            ? `No ${noun} selected.`
                            : `No matching ${noun}.`}
                    </p>
                )}
                {visible.map((item) => {
                    const open = expanded.has(item.id);
                    const inputId = `${id}-${item.id}`;
                    return (
                        <div key={item.id} className="px-2 py-1.5">
                            {/* Baseline alignment, since name and description
                                use fonts with different metrics */}
                            <div className="flex items-baseline gap-2 min-w-0">
                                <Checkbox
                                    id={inputId}
                                    checked={item.checked}
                                    onChange={(e) => {
                                        onToggle(item.id, e.target.checked);
                                        if (
                                            e.target.checked &&
                                            item.expandOnCheck
                                        ) {
                                            setItemExpanded(item.id, true);
                                        }
                                    }}
                                    disabled={isReadOnly}
                                    className="self-center"
                                />
                                <label
                                    htmlFor={inputId}
                                    className="text-xs font-medium text-fg font-mono shrink-0 max-w-[50%] truncate"
                                >
                                    {item.name}
                                </label>
                                <button
                                    type="button"
                                    aria-expanded={open}
                                    aria-label={`${open ? 'Hide' : 'Show'} details of ${item.name}`}
                                    onClick={() =>
                                        setItemExpanded(item.id, !open)
                                    }
                                    className="flex flex-1 items-center gap-2 min-w-0 text-left group"
                                >
                                    <span className="flex-1 min-w-0 truncate text-xs text-fg-muted">
                                        {!open && item.description}
                                    </span>
                                    {item.badges?.map((badge) => (
                                        <Badge
                                            key={badge.label}
                                            title={badge.title}
                                            size="sm"
                                        >
                                            {badge.label}
                                        </Badge>
                                    ))}
                                    <ChevronRight
                                        className={cn(
                                            'w-3.5 h-3.5 shrink-0 text-fg-subtle group-hover:text-fg transition-transform',
                                            open && 'rotate-90',
                                        )}
                                    />
                                </button>
                            </div>
                            {open && (
                                <div className="ml-5.5 mt-1 space-y-1.5">
                                    <p className="text-xs text-fg-muted whitespace-pre-line">
                                        {item.description}
                                    </p>
                                    {item.details}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
