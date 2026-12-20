import { upsert } from '@bensku/y-query';
import { useCallback } from 'react';
import type * as Y from 'yjs';
import {
    deletePersona,
    importProjectPersonas,
    importReferencedAgents,
    type Persona,
    PersonaTable,
} from '@/tables/persona';

type PersonaTarget = 'project' | 'space';

interface UsePersonaActionsProps {
    projectDoc: Y.Doc | null;
    spaceDoc: Y.Doc | null;
}

interface PersonaActions {
    /** Whether the required docs are available for actions to work */
    isReady: boolean;
    createPersona: (persona: Persona, target: PersonaTarget) => void;
    updatePersona: (persona: Persona, target: PersonaTarget) => void;
    deletePersonaAction: (personaKey: string, source: PersonaTarget) => void;
    clonePersona: (persona: Persona, target: PersonaTarget) => void;
    importPersona: (persona: Persona) => void;
}

export function usePersonaActions({
    projectDoc,
    spaceDoc,
}: UsePersonaActionsProps): PersonaActions {
    // Helper to get doc for a target, returns null if not available
    const getDoc = useCallback(
        (target: PersonaTarget): Y.Doc | null => {
            if (target === 'project') {
                return projectDoc ?? null;
            }
            return spaceDoc ?? null;
        },
        [projectDoc, spaceDoc],
    );

    const createPersona = useCallback(
        (persona: Persona, target: PersonaTarget) => {
            const doc = getDoc(target);
            if (!doc) return;

            upsert(doc, PersonaTable, persona);

            // If creating a project persona and space is available, sync to space
            if (target === 'project' && projectDoc && spaceDoc) {
                importProjectPersonas(projectDoc, spaceDoc);
            }
        },
        [getDoc, projectDoc, spaceDoc],
    );

    const updatePersona = useCallback(
        (persona: Persona, target: PersonaTarget) => {
            const doc = getDoc(target);
            if (!doc) return;

            upsert(doc, PersonaTable, persona);

            // If updating a project persona and space is available, sync to space
            if (target === 'project' && projectDoc && spaceDoc) {
                importProjectPersonas(projectDoc, spaceDoc);
            }
        },
        [getDoc, projectDoc, spaceDoc],
    );

    const deletePersonaAction = useCallback(
        (personaKey: string, source: PersonaTarget) => {
            const doc = getDoc(source);
            if (!doc) return;

            deletePersona(doc, personaKey);
        },
        [getDoc],
    );

    const clonePersona = useCallback(
        (persona: Persona, target: PersonaTarget) => {
            const doc = getDoc(target);
            if (!doc) return;

            const clonedPersona: Persona = {
                ...persona,
                key: crypto.randomUUID(),
                title: `${persona.title} (copy)`,
                // Remove importByDefault when cloning to space
                importByDefault:
                    target === 'project' ? persona.importByDefault : null,
            };
            upsert(doc, PersonaTable, clonedPersona);
        },
        [getDoc],
    );

    const importPersona = useCallback(
        (persona: Persona) => {
            if (!spaceDoc) return;

            // Import preserves the key (unlike clone)
            const importedPersona: Persona = {
                ...persona,
                // Remove importByDefault flag when importing to space
                importByDefault: null,
            };
            upsert(spaceDoc, PersonaTable, importedPersona);

            // Also import any agents this preset references
            if (projectDoc) {
                importReferencedAgents(projectDoc, spaceDoc, persona);
            }
        },
        [projectDoc, spaceDoc],
    );

    return {
        isReady: !!projectDoc && !!spaceDoc,
        createPersona,
        updatePersona,
        deletePersonaAction,
        clonePersona,
        importPersona,
    };
}
