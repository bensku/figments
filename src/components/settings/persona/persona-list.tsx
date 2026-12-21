import { Bot } from 'lucide-react';
import type { Persona } from '@/tables/persona';
import { SPACING } from '../styles';
import { PersonaCard, type PersonaSource } from './persona-card';

type ViewType = 'space' | 'project';

const sortByTitle = (a: Persona, b: Persona) => a.title.localeCompare(b.title);

interface PersonaListProps {
    view: ViewType;
    personaType: 'preset' | 'agent';
    instancePersonas: Persona[];
    projectPersonas: Persona[];
    spacePersonas?: Persona[];
    syncedProjectPersonaKeys?: Set<string>;
    outdatedProjectPersonaKeys?: Set<string>;
    /** Whether a space is available for importing personas to */
    hasSpace?: boolean;
    onView: (persona: Persona, source: PersonaSource) => void;
    onEdit: (persona: Persona, source: 'project' | 'space') => void;
    onDelete: (personaKey: string, source: 'project' | 'space') => void;
    onClone: (persona: Persona) => void;
    onImport: (persona: Persona) => void;
}

export function PersonaList({
    view,
    personaType,
    instancePersonas: allInstancePersonas,
    projectPersonas: allProjectPersonas,
    spacePersonas: allSpacePersonas = [],
    syncedProjectPersonaKeys = new Set(),
    outdatedProjectPersonaKeys = new Set(),
    hasSpace = true,
    onView,
    onEdit,
    onDelete,
    onClone,
    onImport,
}: PersonaListProps) {
    const filterByType = (personas: Persona[]) =>
        personas.filter((p) => (p.type ?? 'preset') === personaType);

    const instancePersonas = filterByType(allInstancePersonas);
    const projectPersonas = filterByType(allProjectPersonas);
    const spacePersonas = filterByType(allSpacePersonas);

    const typeLabel = personaType === 'agent' ? 'agents' : 'presets';

    // View-aware empty check
    const isSpaceViewEmpty =
        spacePersonas.length === 0 &&
        projectPersonas.filter((p) => syncedProjectPersonaKeys.has(p.key))
            .length === 0 &&
        instancePersonas.length === 0;

    const isProjectViewEmpty =
        projectPersonas.length === 0 && instancePersonas.length === 0;

    const isEmpty = view === 'space' ? isSpaceViewEmpty : isProjectViewEmpty;

    if (isEmpty) {
        return (
            <div className="flex flex-col items-center justify-center py-12 text-fg-muted">
                <Bot
                    width="48"
                    height="48"
                    className="mb-4 text-fg-subtle"
                    aria-hidden="true"
                />
                <p className="text-sm">
                    {view === 'space'
                        ? `No ${typeLabel} in this space`
                        : `No project ${typeLabel} yet`}
                </p>
                <p className="text-xs text-fg-subtle mt-1">
                    Create a new {personaType} to get started
                </p>
            </div>
        );
    }

    if (view === 'space') {
        return (
            <div
                className={`${SPACING.SECTION_GAP_SM} ${SPACING.CONTENT} w-full`}
            >
                {spacePersonas
                    .filter(
                        (persona) => !syncedProjectPersonaKeys.has(persona.key),
                    )
                    .sort(sortByTitle)
                    .map((persona) => (
                        <PersonaCard
                            key={persona.key}
                            persona={persona}
                            source="space"
                            onEdit={() => onEdit(persona, 'space')}
                            onDelete={() => onDelete(persona.key, 'space')}
                            onClone={() => onClone(persona)}
                        />
                    ))}
                {projectPersonas
                    .filter((persona) =>
                        syncedProjectPersonaKeys.has(persona.key),
                    )
                    .sort(sortByTitle)
                    .map((persona) => {
                        const isOutdated = outdatedProjectPersonaKeys.has(
                            persona.key,
                        );
                        // Show import if outdated and no auto-sync
                        const canImport =
                            isOutdated && !persona.importByDefault;
                        // Allow unlinking if no auto-sync
                        const canUnlink = !persona.importByDefault;
                        return (
                            <PersonaCard
                                key={persona.key}
                                persona={persona}
                                source="project"
                                onEdit={() => onEdit(persona, 'project')}
                                onClone={() => onClone(persona)}
                                onImport={() => onImport(persona)}
                                onDelete={
                                    canUnlink
                                        ? () => onDelete(persona.key, 'space')
                                        : undefined
                                }
                                isSyncedToSpace
                                isOutdated={isOutdated}
                                canImport={canImport}
                            />
                        );
                    })}
                {instancePersonas.map((persona) => (
                    <PersonaCard
                        key={persona.key}
                        persona={persona}
                        source="instance"
                        onEdit={() => onView(persona, 'instance')}
                        onClone={() => onClone(persona)}
                    />
                ))}
            </div>
        );
    }

    // Project view
    return (
        <div className={`${SPACING.SECTION_GAP_SM} ${SPACING.CONTENT} w-full`}>
            {[...projectPersonas].sort(sortByTitle).map((persona) => {
                const isSynced = syncedProjectPersonaKeys.has(persona.key);
                const isOutdated = outdatedProjectPersonaKeys.has(persona.key);
                // Show import if space available and (not synced, or outdated without auto-sync)
                const canImport =
                    hasSpace &&
                    (!isSynced || (isOutdated && !persona.importByDefault));
                return (
                    <PersonaCard
                        key={persona.key}
                        persona={persona}
                        source="project"
                        onEdit={() => onEdit(persona, 'project')}
                        onDelete={() => onDelete(persona.key, 'project')}
                        onClone={() => onClone(persona)}
                        onImport={() => onImport(persona)}
                        isSyncedToSpace={hasSpace && isSynced}
                        isOutdated={isOutdated}
                        canImport={canImport}
                    />
                );
            })}
            {instancePersonas.map((persona) => (
                <PersonaCard
                    key={persona.key}
                    persona={persona}
                    source="instance"
                    onEdit={() => onView(persona, 'instance')}
                    onClone={() => onClone(persona)}
                />
            ))}
        </div>
    );
}
