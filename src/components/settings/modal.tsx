import { useEffect, useState } from 'react';
import {
    type OpenPersona,
    PersonaEditor,
} from '@/components/settings/persona/editor';
import { Modal } from '@/components/ui/modal';
import { useInstance } from '@/context/instance';
import { useOptionalProject } from '@/context/project';
import { useSpace } from '@/context/space';
import { useUser } from '@/context/user';
import type { Persona } from '@/tables/persona';
import { cn } from '@/utils/cn';
import { DeveloperSettings } from './developer';
import { GeneralSettings } from './general';

interface SettingsModalProps {
    isOpen: boolean;
    onClose: () => void;
    defaultTab?: SettingsTab;
    /**
     * Preset to open in editor. Overrides defaultTab.
     */
    openPersona?: OpenPersona;
    onPersonaSaved?: (persona: Persona) => void;
}

export function SettingsModal({
    isOpen,
    onClose,
    defaultTab: requestedTab = 'general',
    openPersona,
    onPersonaSaved,
}: SettingsModalProps) {
    const defaultTab = openPersona ? 'personas' : requestedTab;
    const { userDoc } = useUser();
    const project = useOptionalProject();
    const projectDoc = project?.projectDoc ?? null;
    const { spaceDoc, spaceId } = useSpace();
    const { data: instance, loading: instanceLoading } = useInstance();
    const [activeTab, setActiveTab] = useState<SettingsTab>(defaultTab);
    const defaultPersonaView = spaceDoc ? 'space' : 'project';
    const [personaView, setPersonaView] = useState<'space' | 'project'>(
        defaultPersonaView,
    );

    // Reset to defaults when modal opens
    useEffect(() => {
        if (isOpen) {
            setActiveTab(defaultTab);
            setPersonaView(defaultPersonaView);
        }
    }, [isOpen, defaultTab, defaultPersonaView]);

    const isUserReady = !instanceLoading && userDoc;
    const showDeveloper = !!instance?.dev && !!spaceId && !!projectDoc;
    const tabs = showDeveloper
        ? [...TABS, { id: 'developer' as const, label: 'Developer' }]
        : TABS;

    return (
        <Modal isOpen={isOpen} onClose={onClose} title="Settings" size="xl">
            {isUserReady ? (
                <div className="flex h-full">
                    <SettingsSidebar
                        tabs={tabs}
                        activeTab={activeTab}
                        onTabChange={setActiveTab}
                    />
                    <div className="flex-1 min-h-0">
                        {activeTab === 'general' && (
                            <GeneralSettings userDoc={userDoc} />
                        )}
                        {activeTab === 'developer' &&
                            showDeveloper &&
                            spaceId &&
                            projectDoc && (
                                <DeveloperSettings
                                    projectDoc={projectDoc}
                                    spaceId={spaceId}
                                />
                            )}
                        {(activeTab === 'personas' || activeTab === 'agents') &&
                            !projectDoc && (
                                <div className="p-6 text-center text-gray-500">
                                    Loading...
                                </div>
                            )}
                        {(activeTab === 'personas' || activeTab === 'agents') &&
                            projectDoc && (
                                <div className="h-full w-full">
                                    <PersonaEditor
                                        key={activeTab}
                                        activeView={personaView}
                                        onViewChange={setPersonaView}
                                        personaType={
                                            activeTab === 'agents'
                                                ? 'agent'
                                                : 'preset'
                                        }
                                        isOpen={isOpen}
                                        spaceDoc={spaceDoc}
                                        projectDoc={projectDoc}
                                        instancePersonas={
                                            instance?.personas ?? []
                                        }
                                        models={instance?.models ?? []}
                                        tools={instance?.tools ?? []}
                                        openPersona={
                                            activeTab === 'personas'
                                                ? openPersona
                                                : undefined
                                        }
                                        onPersonaSaved={onPersonaSaved}
                                    />
                                </div>
                            )}
                    </div>
                </div>
            ) : (
                <div className="p-6 text-center text-gray-500">Loading...</div>
            )}
        </Modal>
    );
}

export type SettingsTab = 'general' | 'personas' | 'agents' | 'developer';

interface SettingsSidebarProps {
    tabs: Array<{ id: SettingsTab; label: string }>;
    activeTab: SettingsTab;
    onTabChange: (tab: SettingsTab) => void;
}

const TABS: Array<{ id: SettingsTab; label: string }> = [
    { id: 'general', label: 'General' },
    { id: 'personas', label: 'Presets' },
    { id: 'agents', label: 'Agents' },
];

function SettingsSidebar({
    tabs,
    activeTab,
    onTabChange,
}: SettingsSidebarProps) {
    return (
        <nav className="w-48 shrink-0 border-r border-gray-200 py-4">
            <ul className="space-y-1 px-2">
                {tabs.map((tab) => (
                    <li key={tab.id}>
                        <button
                            type="button"
                            onClick={() => onTabChange(tab.id)}
                            className={cn(
                                'w-full text-left px-3 py-2 text-sm rounded-lg transition-colors',
                                activeTab === tab.id
                                    ? 'bg-gray-100 text-gray-900 font-medium'
                                    : 'text-gray-600 hover:bg-gray-50',
                            )}
                        >
                            {tab.label}
                        </button>
                    </li>
                ))}
            </ul>
        </nav>
    );
}
