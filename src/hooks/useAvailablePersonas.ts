import { any } from '@bensku/y-query';
import { useQuery, useRow } from '@bensku/y-query-react';
import { useMemo } from 'react';
import type * as Y from 'yjs';
import type { PersonaSource } from '@/components/settings/persona/persona-card';
import { useOptionalInstance } from '@/context/instance';
import { useOptionalProject } from '@/context/project';
import {
    type Persona,
    PersonaSelectionTable,
    type PersonaSlot,
    PersonaTable,
} from '@/tables/persona';

export interface PersonaWithSource {
    persona: Persona;
    source: PersonaSource;
}

export interface SelectedPersona extends PersonaWithSource {
    slot: PersonaSlot;
}

/**
 * Hook to get all available personas from instance, space, and project sources.
 * Also returns the currently selected personas based on user selection.
 */
export function useAvailablePersonas(spaceDoc: Y.Doc) {
    const instancePersonas = useOptionalInstance()?.data?.personas ?? [];
    const projectContext = useOptionalProject();
    const projectDoc = projectContext?.projectDoc ?? null;
    const spacePersonas = useQuery(
        spaceDoc,
        PersonaTable,
        () => any(),
        [],
        'content',
    );

    // Note: React hooks must be called unconditionally, so we query spaceDoc as
    // fallback when projectDoc is null. The result is discarded in that case.
    // This is slightly wasteful but only happens briefly during initial load.
    const projectPersonasQuery = useQuery(
        projectDoc ?? spaceDoc,
        PersonaTable,
        () => any(),
        [],
        'content',
    );
    const projectPersonas = projectDoc ? projectPersonasQuery : [];

    // Build ordered list with sources (same order as editor modal, sorted alphabetically within categories)
    const allPersonasWithSource = useMemo(() => {
        const spacePersonaKeys = new Set(spacePersonas.map((p) => p.key));
        const sortByTitle = (a: Persona, b: Persona) =>
            a.title.localeCompare(b.title);

        // 1. Space personas (excluding those synced from project), sorted alphabetically
        const spaceOnly = spacePersonas
            .filter((p) => !projectPersonas.find((up) => up.key === p.key))
            .sort(sortByTitle)
            .map((p): PersonaWithSource => ({ persona: p, source: 'space' }));

        // 2. Project personas synced to space, sorted alphabetically
        const projectSynced = projectPersonas
            .filter((p) => spacePersonaKeys.has(p.key))
            .sort(sortByTitle)
            .map((p): PersonaWithSource => ({ persona: p, source: 'project' }));

        // 3. Instance personas (keep original order)
        const instanceList = instancePersonas.map(
            (p): PersonaWithSource => ({ persona: p, source: 'instance' }),
        );

        return [...spaceOnly, ...projectSynced, ...instanceList].filter(
            ({ persona }) => (persona.type ?? 'preset') === 'preset',
        );
    }, [instancePersonas, spacePersonas, projectPersonas]);

    const allPersonas = useMemo(
        () => allPersonasWithSource.map((p) => p.persona),
        [allPersonasWithSource],
    );

    // Project presets that could be imported to this space
    const importablePersonas = useMemo(() => {
        const spacePersonaKeys = new Set(spacePersonas.map((p) => p.key));
        return projectPersonas
            .filter(
                (p) =>
                    !spacePersonaKeys.has(p.key) &&
                    (p.type ?? 'preset') === 'preset',
            )
            .sort((a, b) => a.title.localeCompare(b.title))
            .map((p): PersonaWithSource => ({ persona: p, source: 'project' }));
    }, [spacePersonas, projectPersonas]);

    const personaSelection = useRow(
        spaceDoc,
        PersonaSelectionTable,
        'default-user',
        'content',
    );
    const firstPersona = allPersonas[0];
    const slots = useMemo(
        () =>
            personaSelection?.slots ??
            (firstPersona
                ? [{ id: 'default', personaId: firstPersona.key }]
                : []),
        [personaSelection, firstPersona],
    );

    // Slots whose personas are available, in selection order
    const selectedPersonas = useMemo(() => {
        const byKey = new Map(
            allPersonasWithSource.map((p) => [p.persona.key, p]),
        );
        return slots.flatMap((slot): SelectedPersona[] => {
            const persona = byKey.get(slot.personaId);
            return persona ? [{ ...persona, slot }] : [];
        });
    }, [slots, allPersonasWithSource]);

    const enabledPersonas = useMemo(
        () => selectedPersonas.map((p) => p.persona),
        [selectedPersonas],
    );

    return {
        /** All personas with their source information */
        allPersonasWithSource,
        /** All personas (flat list) */
        allPersonas,
        /** Project presets that are not yet in this space */
        importablePersonas,
        /** Current selection, including personas that are not available */
        slots,
        /** Selected personas that are available */
        selectedPersonas,
        /** Personas that reply to new messages; may contain duplicates */
        enabledPersonas,
    };
}
