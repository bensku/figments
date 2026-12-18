import { ChevronRight, Search } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { cn } from '@/utils/cn';
import { CHECKBOX_CLASS, INPUT_BASE } from '../styles';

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
                <div className="relative flex-1">
                    <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
                    <input
                        type="search"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={`Search ${items.length} ${noun}...`}
                        aria-label={`Search ${noun}`}
                        className={cn(
                            'w-full pl-7 pr-2 py-1 text-xs bg-white',
                            INPUT_BASE,
                        )}
                    />
                </div>
                <button
                    type="button"
                    aria-pressed={selectedOnly}
                    onClick={() => setSelectedOnly(!selectedOnly)}
                    className={cn(
                        'px-2 py-1 text-xs rounded-md border whitespace-nowrap',
                        selectedOnly
                            ? 'bg-blue-50 border-blue-300 text-blue-700'
                            : 'border-gray-300 text-gray-600 hover:bg-gray-50',
                    )}
                >
                    {selectedCount} selected
                </button>
            </div>

            <div className="border border-gray-200 rounded-md divide-y divide-gray-100 max-h-72 overflow-y-auto">
                {visible.length === 0 && (
                    <p className="px-2 py-3 text-xs text-gray-400 text-center">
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
                                <input
                                    id={inputId}
                                    type="checkbox"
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
                                    className={cn(
                                        CHECKBOX_CLASS,
                                        'self-center',
                                    )}
                                />
                                <label
                                    htmlFor={inputId}
                                    className="text-xs font-medium text-gray-700 font-mono shrink-0 max-w-[50%] truncate"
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
                                    <span className="flex-1 min-w-0 truncate text-xs text-gray-500">
                                        {!open && item.description}
                                    </span>
                                    {item.badges?.map((badge) => (
                                        <span
                                            key={badge.label}
                                            title={badge.title}
                                            className="shrink-0 px-1.5 py-0.5 text-[10px] leading-none rounded bg-gray-100 text-gray-600"
                                        >
                                            {badge.label}
                                        </span>
                                    ))}
                                    <ChevronRight
                                        className={cn(
                                            'w-3.5 h-3.5 shrink-0 text-gray-400 group-hover:text-gray-600 transition-transform',
                                            open && 'rotate-90',
                                        )}
                                    />
                                </button>
                            </div>
                            {open && (
                                <div className="ml-5.5 mt-1 space-y-1.5">
                                    <p className="text-xs text-gray-500 whitespace-pre-line">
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
