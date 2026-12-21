import { any } from '@bensku/y-query';
import { useQuery } from '@bensku/y-query-react';
import { Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type * as Y from 'yjs';
import { Button } from '@/components/ui/button';
import { Tabs } from '@/components/ui/tabs';
import type { Model } from '@/context/instance';
import type { ToolMeta } from '@/llm/tool/types';
import { type Persona, PersonaTable } from '@/tables/persona';
import { deepEqual } from '@/utils/equal';
import { SPACING } from '../styles';
import { PaneHeader } from '../ui';
import { PersonaForm } from './editor-form';
import { usePersonaActions } from './hooks';
import type { PersonaSource } from './persona-card';
import { PersonaList } from './persona-list';

type ViewType = 'space' | 'project';
type EditorState =
    | { mode: 'list' }
    | { mode: 'view'; persona: Persona; source: PersonaSource }
    | { mode: 'create'; target: 'project' | 'space'; persona?: Persona }
    | { mode: 'edit'; persona: Persona; target: 'project' | 'space' };

export interface PersonaEditorProps {
    activeView: ViewType;
    onViewChange: (view: ViewType) => void;
    personaType?: 'preset' | 'agent';
    isOpen: boolean;
    spaceDoc: Y.Doc | null;
    projectDoc: Y.Doc;
    instancePersonas: Persona[];
    models: Model[];
    tools: ToolMeta[];
    /**
     * Persona to open for editing when the editor is opened.
     */
    openPersona?: OpenPersona;
    /**
     * Called when the persona given in openPersona has been saved.
     */
    onPersonaSaved?: (persona: Persona) => void;
}

export interface OpenPersona {
    persona: Persona;
    /**
     * If true, a copy of the persona is created to space instead of
     * editing it.
     */
    copy: boolean;
}

export function PersonaEditor({
    activeView,
    onViewChange,
    personaType = 'preset',
    isOpen,
    spaceDoc,
    projectDoc,
    instancePersonas,
    models,
    tools,
    openPersona,
    onPersonaSaved,
}: PersonaEditorProps) {
    const hasSpace = !!spaceDoc;

    const [editorState, setEditorState] = useState<EditorState>({
        mode: 'list',
    });

    // Build tabs based on whether space is available
    const viewTabs = useMemo(
        () =>
            hasSpace
                ? [
                      { id: 'space', label: 'Space' },
                      { id: 'project', label: 'Project' },
                  ]
                : [{ id: 'project', label: 'Project' }],
        [hasSpace],
    );

    // Key of persona given in openPersona (or its copy)
    const openedKey = useRef<string | null>(null);

    // Reset editor state when modal opens
    useEffect(() => {
        if (!isOpen) {
            return;
        }
        if (!openPersona) {
            openedKey.current = null;
            setEditorState({ mode: 'list' });
        } else if (openPersona.copy) {
            const persona: Persona = {
                ...openPersona.persona,
                key: crypto.randomUUID(),
                importByDefault: null,
            };
            openedKey.current = persona.key;
            setEditorState({ mode: 'create', target: 'space', persona });
        } else {
            openedKey.current = openPersona.persona.key;
            setEditorState({
                mode: 'edit',
                persona: openPersona.persona,
                target: 'space',
            });
        }
    }, [isOpen, openPersona]);

    // Query personas from each source
    // Note: React hooks must be called unconditionally, so we query projectDoc as
    // fallback when spaceDoc is null. The result is discarded in that case.
    const spacePersonasQuery = useQuery(
        spaceDoc ?? projectDoc,
        PersonaTable,
        () => any(),
        [],
        'content',
    );
    const spacePersonas = spaceDoc ? spacePersonasQuery : [];

    const projectPersonas = useQuery(
        projectDoc,
        PersonaTable,
        () => any(),
        [],
        'content',
    );

    // Compute which user personas are synced to space and which are outdated
    const { syncedProjectPersonaKeys, outdatedProjectPersonaKeys } =
        useMemo(() => {
            const spacePersonaMap = new Map(
                spacePersonas.map((p) => [p.key, p]),
            );
            const synced = new Set<string>();
            const outdated = new Set<string>();

            for (const projectPersona of projectPersonas) {
                const spacePersona = spacePersonaMap.get(projectPersona.key);
                if (spacePersona) {
                    synced.add(projectPersona.key);
                    // Compare content (excluding importByDefault which is project-only)
                    const { importByDefault: _u, ...projectContent } =
                        projectPersona;
                    const { importByDefault: _s, ...spaceContent } =
                        spacePersona;
                    if (!deepEqual(projectContent, spaceContent)) {
                        outdated.add(projectPersona.key);
                    }
                }
            }

            return {
                syncedProjectPersonaKeys: synced,
                outdatedProjectPersonaKeys: outdated,
            };
        }, [spacePersonas, projectPersonas]);

    // Collect all agent personas for the agent picker (used when editing presets)
    const availableAgents = useMemo(() => {
        const byKey = new Map<string, Persona>();
        for (const p of instancePersonas) {
            if ((p.type ?? 'preset') === 'agent') byKey.set(p.key, p);
        }
        for (const p of spacePersonas) {
            if ((p.type ?? 'preset') === 'agent') byKey.set(p.key, p);
        }
        for (const p of projectPersonas) {
            if ((p.type ?? 'preset') === 'agent') byKey.set(p.key, p);
        }
        return [...byKey.values()];
    }, [instancePersonas, spacePersonas, projectPersonas]);

    const typeLabel = personaType === 'agent' ? 'Agent' : 'Preset';

    const actions = usePersonaActions({ projectDoc, spaceDoc });

    const handleTabChange = (tabId: string) => {
        onViewChange(tabId as ViewType);
        setEditorState({ mode: 'list' });
    };

    const handleView = (persona: Persona, source: PersonaSource) => {
        setEditorState({ mode: 'view', persona, source });
    };

    const handleEdit = (persona: Persona, target: 'project' | 'space') => {
        setEditorState({ mode: 'edit', persona, target });
    };

    const handleCreate = () => {
        // Only create in space if space is available and in space view
        const target = activeView === 'space' && hasSpace ? 'space' : 'project';
        setEditorState({ mode: 'create', target });
    };

    const handleDelete = (personaKey: string, source: 'project' | 'space') => {
        actions.deletePersonaAction(personaKey, source);
    };

    const handleClone = (persona: Persona) => {
        // In space view, clone to space; in project view, clone to project
        const target = activeView === 'space' ? 'space' : 'project';
        actions.clonePersona(persona, target);
    };

    const handleImport = (persona: Persona) => {
        actions.importPersona(persona);
    };

    const handleSave = (persona: Persona) => {
        if (editorState.mode === 'create') {
            actions.createPersona(persona, editorState.target);
        } else if (editorState.mode === 'edit') {
            actions.updatePersona(persona, editorState.target);
        }
        setEditorState({ mode: 'list' });
        if (persona.key === openedKey.current) {
            openedKey.current = null;
            onPersonaSaved?.(persona);
        }
    };

    const handleCancel = () => {
        setEditorState({ mode: 'list' });
    };

    const renderContent = () => {
        switch (editorState.mode) {
            case 'view':
                return (
                    <div className="flex flex-col h-full w-full">
                        <PaneHeader
                            title={`View ${typeLabel}`}
                            onBack={handleCancel}
                        />
                        <PersonaForm
                            mode="view"
                            personaType={editorState.persona.type ?? 'preset'}
                            persona={editorState.persona}
                            models={models}
                            tools={tools}
                            availableAgents={availableAgents}
                            showImportByDefault={
                                editorState.source === 'project'
                            }
                        />
                    </div>
                );

            case 'create':
                return (
                    <div className="flex flex-col h-full w-full">
                        <PaneHeader
                            title={
                                editorState.persona
                                    ? `Copy ${typeLabel} to Space`
                                    : `Create ${editorState.target === 'project' ? 'Project' : 'Space'} ${typeLabel}`
                            }
                            onBack={handleCancel}
                        />
                        <PersonaForm
                            mode="create"
                            personaType={personaType}
                            persona={editorState.persona}
                            models={models}
                            tools={tools}
                            availableAgents={availableAgents}
                            onSave={handleSave}
                            onCancel={handleCancel}
                            showImportByDefault={
                                editorState.target === 'project'
                            }
                        />
                    </div>
                );

            case 'edit':
                return (
                    <div className="flex flex-col h-full w-full">
                        <PaneHeader
                            title={`Edit ${typeLabel}`}
                            onBack={handleCancel}
                        />
                        <PersonaForm
                            mode="edit"
                            personaType={editorState.persona.type ?? 'preset'}
                            persona={editorState.persona}
                            models={models}
                            tools={tools}
                            availableAgents={availableAgents}
                            onSave={handleSave}
                            onCancel={handleCancel}
                            showImportByDefault={
                                editorState.target === 'project'
                            }
                        />
                    </div>
                );

            default:
                return (
                    <div className="flex flex-col h-full w-full">
                        <div
                            className={`${SPACING.LIST_HEADER} flex justify-between items-center`}
                        >
                            <Tabs
                                tabs={viewTabs}
                                activeTab={activeView}
                                onTabChange={handleTabChange}
                            />
                            <Button variant="primary" onClick={handleCreate}>
                                <Plus className="w-4 h-4" aria-hidden="true" />
                                New
                            </Button>
                        </div>
                        <div className="flex-1 overflow-y-auto overflow-x-hidden">
                            <PersonaList
                                view={activeView}
                                personaType={personaType}
                                instancePersonas={instancePersonas}
                                projectPersonas={projectPersonas}
                                spacePersonas={spacePersonas}
                                syncedProjectPersonaKeys={
                                    syncedProjectPersonaKeys
                                }
                                outdatedProjectPersonaKeys={
                                    outdatedProjectPersonaKeys
                                }
                                hasSpace={hasSpace}
                                onView={handleView}
                                onEdit={handleEdit}
                                onDelete={handleDelete}
                                onClone={handleClone}
                                onImport={handleImport}
                            />
                        </div>
                    </div>
                );
        }
    };

    return renderContent();
}
