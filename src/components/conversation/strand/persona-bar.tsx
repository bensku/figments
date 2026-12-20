import { getKey, upsert } from '@bensku/y-query';
import { Plus, Search, Settings, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as Y from 'yjs';
import { SettingsModal } from '@/components/settings/modal';
import {
    sourceBadgeStyles,
    sourceLabels,
} from '@/components/settings/persona/constants';
import type { OpenPersona } from '@/components/settings/persona/editor';
import { FeatureList } from '@/components/settings/persona/feature-list';
import { ModelPicker } from '@/components/settings/persona/model-picker';
import { Popover } from '@/components/ui/popover';
import { VendorIcon } from '@/components/ui/vendor-icon';
import type { FeatureConfig } from '@/config/schema';
import { type Model, useOptionalInstance } from '@/context/instance';
import { useOptionalProject } from '@/context/project';
import { useOptionalUser } from '@/context/user';
import type {
    PersonaWithSource,
    SelectedPersona,
} from '@/hooks/useAvailablePersonas';
import {
    importReferencedAgents,
    type Persona,
    PersonaSelectionTable,
    type PersonaSlot,
    PersonaTable,
} from '@/tables/persona';
import { cn } from '@/utils/cn';
import { deepEqual } from '@/utils/equal';

const SELECTION_KEY = 'default-user';

/**
 * Changes to the persona selection. Personas that are not owned by the space
 * are copied to it when they are first changed.
 */
function usePersonaSlots(spaceDoc: Y.Doc, fallbackSlots: PersonaSlot[]) {
    const projectDoc = useOptionalProject()?.projectDoc ?? null;
    const instancePersonas = useOptionalInstance()?.data?.personas;

    // Read from docs instead of rendered state, so that quick successive
    // changes don't each copy the persona
    const currentSlots = useCallback(
        () =>
            getKey(spaceDoc, PersonaSelectionTable, SELECTION_KEY)?.slots ??
            fallbackSlots,
        [spaceDoc, fallbackSlots],
    );

    const writeSlots = useCallback(
        (slots: PersonaSlot[]) =>
            upsert(spaceDoc, PersonaSelectionTable, {
                key: SELECTION_KEY,
                slots,
            }),
        [spaceDoc],
    );

    const addPersona = useCallback(
        ({ persona, source }: PersonaWithSource) => {
            if (
                source === 'project' &&
                projectDoc &&
                !getKey(spaceDoc, PersonaTable, persona.key)
            ) {
                // Project presets must be in space for them to be usable
                upsert(spaceDoc, PersonaTable, {
                    ...persona,
                    importByDefault: null,
                });
                importReferencedAgents(projectDoc, spaceDoc, persona);
            }
            writeSlots([
                ...currentSlots(),
                { id: crypto.randomUUID(), personaId: persona.key },
            ]);
        },
        [spaceDoc, projectDoc, currentSlots, writeSlots],
    );

    const removeSlot = useCallback(
        (slotId: string) =>
            writeSlots(currentSlots().filter((slot) => slot.id !== slotId)),
        [currentSlots, writeSlots],
    );

    const setSlotPersona = useCallback(
        (slotId: string, personaId: string) =>
            writeSlots(
                currentSlots().map((slot) =>
                    slot.id === slotId ? { ...slot, personaId } : slot,
                ),
            ),
        [currentSlots, writeSlots],
    );

    const editPersona = useCallback(
        (slotId: string, changes: Partial<Omit<Persona, 'key'>>) => {
            const slot = currentSlots().find((slot) => slot.id === slotId);
            if (!slot) {
                return;
            }
            const spacePersona = getKey(spaceDoc, PersonaTable, slot.personaId);
            const projectPersona = projectDoc
                ? getKey(projectDoc, PersonaTable, slot.personaId)
                : null;
            const persona =
                spacePersona ??
                instancePersonas?.find((p) => p.key === slot.personaId);
            if (!persona) {
                return;
            }

            if (spacePersona && !projectPersona) {
                // Space's own persona, can be edited in place
                const updated = { ...spacePersona, ...changes };
                if (!deepEqual(updated, spacePersona)) {
                    upsert(spaceDoc, PersonaTable, updated);
                }
            } else {
                // Instance and project personas are not editable here; copy
                const copy: Persona = {
                    ...persona,
                    ...changes,
                    key: crypto.randomUUID(),
                    importByDefault: null,
                };
                if (deepEqual({ ...persona, ...changes }, persona)) {
                    return; // Nothing changed, don't copy yet
                }
                upsert(spaceDoc, PersonaTable, copy);
                if (projectDoc && projectPersona) {
                    importReferencedAgents(
                        projectDoc,
                        spaceDoc,
                        projectPersona,
                    );
                }
                setSlotPersona(slotId, copy.key);
            }
        },
        [spaceDoc, projectDoc, instancePersonas, currentSlots, setSlotPersona],
    );

    return { addPersona, removeSlot, setSlotPersona, editPersona };
}

interface PersonaBarProps {
    spaceDoc: Y.Doc;
    slots: PersonaSlot[];
    selectedPersonas: SelectedPersona[];
    allPersonasWithSource: PersonaWithSource[];
    importablePersonas: PersonaWithSource[];
}

/**
 * Presets that reply to new messages, with controls to add, remove and
 * customize them.
 */
export function PersonaBar({
    spaceDoc,
    slots,
    selectedPersonas,
    allPersonasWithSource,
    importablePersonas,
}: PersonaBarProps) {
    const models = useOptionalInstance()?.data?.models ?? [];
    const hasUserDoc = !!useOptionalUser()?.userDoc;
    const actions = usePersonaSlots(spaceDoc, slots);
    const [openSlot, setOpenSlot] = useState<string | null>(null);
    const [settings, setSettings] = useState<{
        slotId: string;
        openPersona: OpenPersona;
    } | null>(null);

    const openSettings = (selected: SelectedPersona) => {
        setOpenSlot(null);
        setSettings({
            slotId: selected.slot.id,
            openPersona: {
                persona: selected.persona,
                copy: selected.source !== 'space',
            },
        });
    };

    return (
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {selectedPersonas.map((selected) => (
                <PersonaChip
                    key={selected.slot.id}
                    selected={selected}
                    models={models}
                    isOpen={openSlot === selected.slot.id}
                    onToggle={() =>
                        setOpenSlot((current) =>
                            current === selected.slot.id
                                ? null
                                : selected.slot.id,
                        )
                    }
                    onClose={() => setOpenSlot(null)}
                    onEdit={(changes) =>
                        actions.editPersona(selected.slot.id, changes)
                    }
                    onRemove={() => {
                        setOpenSlot(null);
                        actions.removeSlot(selected.slot.id);
                    }}
                    onOpenSettings={
                        hasUserDoc ? () => openSettings(selected) : undefined
                    }
                />
            ))}
            <AddPersonaButton
                options={[
                    ...allPersonasWithSource.filter(
                        (p) => p.source !== 'instance',
                    ),
                    ...importablePersonas,
                    ...allPersonasWithSource.filter(
                        (p) => p.source === 'instance',
                    ),
                ]}
                models={models}
                showLabel={selectedPersonas.length === 0}
                onAdd={actions.addPersona}
            />
            {settings && (
                <SettingsModal
                    isOpen
                    onClose={() => setSettings(null)}
                    openPersona={settings.openPersona}
                    onPersonaSaved={(persona) => {
                        actions.setSlotPersona(settings.slotId, persona.key);
                        setSettings(null);
                    }}
                />
            )}
        </div>
    );
}

/**
 * Vendor logo and name of persona's model.
 */
function ModelLabel({
    modelId,
    models,
    className,
}: {
    modelId: string;
    models: Model[];
    className?: string;
}) {
    const model = models.find((m) => m.id === modelId);
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1 min-w-0 text-[0.6875rem] text-gray-400',
                className,
            )}
        >
            <VendorIcon vendor={model?.vendor} className="w-3 h-3" />
            <span className="truncate">{model?.displayName ?? modelId}</span>
        </span>
    );
}

interface PersonaChipProps {
    selected: SelectedPersona;
    models: Model[];
    isOpen: boolean;
    onToggle: () => void;
    onClose: () => void;
    onEdit: (changes: Partial<Omit<Persona, 'key'>>) => void;
    onRemove: () => void;
    onOpenSettings?: () => void;
}

function PersonaChip({
    selected,
    models,
    isOpen,
    onToggle,
    onClose,
    onEdit,
    onRemove,
    onOpenSettings,
}: PersonaChipProps) {
    const { persona } = selected;
    const buttonRef = useRef<HTMLButtonElement>(null);

    return (
        <div className="relative min-w-0">
            <button
                ref={buttonRef}
                type="button"
                onClick={onToggle}
                className={cn(
                    'flex items-center gap-1.5 max-w-64 px-2 py-0.5 rounded-full border text-xs transition-colors',
                    isOpen
                        ? 'border-gray-400 bg-white'
                        : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50',
                )}
            >
                <span className="font-medium text-gray-700 truncate shrink-0 max-w-32">
                    {persona.title || persona.key}
                </span>
                <ModelLabel modelId={persona.model} models={models} />
            </button>
            {isOpen && (
                <Popover
                    anchorRef={buttonRef}
                    onClose={onClose}
                    className="w-80"
                >
                    <PersonaCustomizer
                        selected={selected}
                        models={models}
                        onEdit={onEdit}
                        onRemove={onRemove}
                        onOpenSettings={onOpenSettings}
                    />
                </Popover>
            )}
        </div>
    );
}

interface PersonaCustomizerProps {
    selected: SelectedPersona;
    models: Model[];
    onEdit: (changes: Partial<Omit<Persona, 'key'>>) => void;
    onRemove: () => void;
    onOpenSettings?: () => void;
}

/**
 * Quick customization of a selected persona.
 */
function PersonaCustomizer({
    selected,
    models,
    onEdit,
    onRemove,
    onOpenSettings,
}: PersonaCustomizerProps) {
    const { persona, source } = selected;

    // Title is saved when editing ends, to not write every keystroke
    const [title, setTitle] = useState(persona.title);
    useEffect(() => setTitle(persona.title), [persona.title]);
    const saveTitle = () => {
        const trimmed = title.trim();
        if (trimmed && trimmed !== persona.title) {
            onEdit({ title: trimmed });
        } else {
            setTitle(persona.title);
        }
    };

    const model = models.find((m) => m.id === persona.model);
    const features = model?.features ?? [];
    const hasQuickSettings = features.some((feature) => feature.quickSetting);

    const setFeature = (
        featureId: string,
        value: FeatureConfig['value'] | null,
    ) => {
        const others = persona.features.filter((f) => f.feature !== featureId);
        onEdit({
            features:
                value === null
                    ? others
                    : [...others, { feature: featureId, value }],
        });
    };

    return (
        <div className="p-3 space-y-3">
            <div>
                <label
                    htmlFor={`persona-title-${selected.slot.id}`}
                    className="block text-xs font-medium text-gray-700 mb-1"
                >
                    Title
                </label>
                <input
                    id={`persona-title-${selected.slot.id}`}
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    onBlur={saveTitle}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                            e.currentTarget.blur();
                        }
                    }}
                    className="w-full px-2.5 py-1.5 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
            </div>
            <div>
                <span className="block text-xs font-medium text-gray-700 mb-1">
                    Model
                </span>
                <ModelPicker
                    models={models}
                    value={persona.model}
                    onChange={(model) => onEdit({ model })}
                />
            </div>
            {hasQuickSettings && (
                <div className="max-h-64 overflow-y-auto pt-2 border-t border-gray-100">
                    <FeatureList
                        // Different models have different features
                        key={persona.model}
                        features={features}
                        values={persona.features}
                        onUpdate={setFeature}
                        onRemove={(featureId) => setFeature(featureId, null)}
                        isReadOnly={false}
                        visible={(feature) => !!feature.quickSetting}
                    />
                </div>
            )}
            {source !== 'space' && (
                <p className="text-xs text-gray-400">
                    This is a {sourceLabels[source].toLowerCase()} preset.
                    Changes are saved to a copy in this space.
                </p>
            )}
            <div className="flex items-center justify-between pt-2 border-t border-gray-100">
                {onOpenSettings ? (
                    <button
                        type="button"
                        onClick={onOpenSettings}
                        className="inline-flex items-center gap-1.5 px-2 py-1 text-xs text-gray-600 rounded-md hover:bg-gray-100"
                    >
                        <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                        All settings
                    </button>
                ) : (
                    <span />
                )}
                <button
                    type="button"
                    onClick={onRemove}
                    className="inline-flex items-center gap-1.5 px-2 py-1 text-xs text-red-600 rounded-md hover:bg-red-50"
                >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Remove
                </button>
            </div>
        </div>
    );
}

interface AddPersonaButtonProps {
    options: PersonaWithSource[];
    models: Model[];
    showLabel: boolean;
    onAdd: (persona: PersonaWithSource) => void;
}

/**
 * Button that opens a searchable list of presets to add.
 */
function AddPersonaButton({
    options,
    models,
    showLabel,
    onAdd,
}: AddPersonaButtonProps) {
    const [isOpen, setIsOpen] = useState(false);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const close = useCallback(() => setIsOpen(false), []);

    return (
        <div className="relative">
            <button
                ref={buttonRef}
                type="button"
                onClick={() => setIsOpen(!isOpen)}
                title="Add preset"
                className={cn(
                    'flex items-center gap-1 py-0.5 rounded-full border border-dashed text-xs text-gray-500 transition-colors',
                    showLabel ? 'px-2' : 'px-1',
                    isOpen
                        ? 'border-gray-400 text-gray-700'
                        : 'border-gray-300 hover:border-gray-400 hover:text-gray-700',
                )}
            >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                {showLabel && <span>Add preset</span>}
            </button>
            {isOpen && (
                <Popover anchorRef={buttonRef} onClose={close} className="w-80">
                    <PersonaSearch
                        options={options}
                        models={models}
                        onSelect={(persona) => {
                            onAdd(persona);
                            close();
                        }}
                    />
                </Popover>
            )}
        </div>
    );
}

function PersonaSearch({
    options,
    models,
    onSelect,
}: {
    options: PersonaWithSource[];
    models: Model[];
    onSelect: (persona: PersonaWithSource) => void;
}) {
    const [query, setQuery] = useState('');
    const [highlighted, setHighlighted] = useState(0);
    const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

    const visible = useMemo(() => {
        const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
        return options.filter(({ persona }) => {
            const model = models.find((m) => m.id === persona.model);
            const haystack =
                `${persona.title} ${model?.displayName ?? persona.model}`.toLowerCase();
            return terms.every((term) => haystack.includes(term));
        });
    }, [options, models, query]);

    // biome-ignore lint/correctness/useExhaustiveDependencies: reset highlight when search changes
    useEffect(() => setHighlighted(0), [query]);

    useEffect(() => {
        itemRefs.current[highlighted]?.scrollIntoView({ block: 'nearest' });
    }, [highlighted]);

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
                event.preventDefault();
                const option = visible[highlighted];
                if (option) {
                    onSelect(option);
                }
                break;
            }
        }
    };

    return (
        <div>
            <div className="flex items-center gap-2 px-2.5 py-2 border-b border-gray-100">
                <Search
                    className="w-4 h-4 text-gray-400 shrink-0"
                    aria-hidden="true"
                />
                <input
                    // biome-ignore lint/a11y/noAutofocus: picker was opened to search
                    autoFocus
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="Search presets..."
                    className="flex-1 text-sm focus:outline-none"
                />
            </div>
            <div className="max-h-72 overflow-y-auto py-1">
                {visible.length === 0 && (
                    <div className="px-3 py-2 text-sm text-gray-500">
                        No presets found
                    </div>
                )}
                {visible.map((option, index) => (
                    <button
                        key={option.persona.key}
                        ref={(el) => {
                            itemRefs.current[index] = el;
                        }}
                        type="button"
                        tabIndex={-1}
                        onClick={() => onSelect(option)}
                        onMouseEnter={() => setHighlighted(index)}
                        className={cn(
                            'w-[calc(100%-0.5rem)] mx-1 flex items-center gap-2 px-2 py-1.5 rounded-md text-left',
                            index === highlighted && 'bg-gray-100',
                        )}
                    >
                        <div className="min-w-0 flex-1">
                            <div className="text-sm font-medium text-gray-700 truncate">
                                {option.persona.title || option.persona.key}
                            </div>
                            <ModelLabel
                                modelId={option.persona.model}
                                models={models}
                                className="flex"
                            />
                        </div>
                        <span
                            className={`shrink-0 px-1.5 py-0.5 text-xs font-medium rounded-full ${sourceBadgeStyles[option.source]}`}
                        >
                            {sourceLabels[option.source]}
                        </span>
                    </button>
                ))}
            </div>
        </div>
    );
}
