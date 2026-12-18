import { useEffect, useMemo, useRef, useState } from 'react';
import { Select } from '@/components/ui/select';
import type { FeatureConfig, SkillsConfig, ToolConfig } from '@/config/schema';
import { type Model, useOptionalInstance } from '@/context/instance';
import { useAutoExpandingTextarea } from '@/hooks/useAutoExpandingTextarea';
import { useAutoFocus } from '@/hooks/useAutoFocus';
import type { ToolMeta } from '@/llm/tool/types';
import type { Persona } from '@/tables/persona';
import { cn } from '@/utils/cn';
import { INPUT_WIDTHS, inputClass } from '../styles';
import {
    Button,
    CheckboxField,
    Field,
    InlineField,
    PaneContent,
    PaneFooter,
    SettingsSection,
} from '../ui';
import { AgentList } from './agent-list';
import { CollapsibleTextarea } from './collapsible-textarea';
import { FeatureList } from './feature-list';
import { ModelPicker } from './model-picker';
import { DEFAULT_SKILLS, isSkillDiscoverable, SkillList } from './skill-list';
import { ToolList } from './tool-list';

type FormMode = 'view' | 'edit' | 'create';

/**
 * Select value for no sandbox. Select can't have an empty value, since that
 * shows its placeholder instead.
 */
const NO_SANDBOX = '__none__';

interface PersonaFormProps {
    mode: FormMode;
    personaType: 'preset' | 'agent';
    persona?: Partial<Persona>;
    models: Model[];
    tools: ToolMeta[];
    availableAgents?: Persona[];
    onSave?: (persona: Persona) => void;
    onCancel?: () => void;
    showImportByDefault?: boolean;
}

export function PersonaForm({
    mode,
    personaType,
    persona,
    models,
    tools,
    availableAgents = [],
    onSave,
    onCancel,
    showImportByDefault = false,
}: PersonaFormProps) {
    const isReadOnly = mode === 'view';

    const [title, setTitle] = useState(persona?.title ?? '');
    const [model, setModel] = useState(persona?.model ?? '');
    const [systemPrompt, setSystemPrompt] = useState(
        persona?.systemPrompt ?? '',
    );
    const [promptSuffix, setPromptSuffix] = useState(
        persona?.promptSuffix ?? '',
    );
    const [importByDefault, setImportByDefault] = useState(
        persona?.importByDefault ?? false,
    );
    const [features, setFeatures] = useState<FeatureConfig[]>(
        persona?.features ?? [],
    );
    const [enabledTools, setEnabledTools] = useState<ToolConfig[]>(
        persona?.tools ?? [],
    );
    const [skills, setSkills] = useState<SkillsConfig>(
        persona?.skills ?? DEFAULT_SKILLS,
    );
    const [sandbox, setSandbox] = useState(persona?.sandbox);
    const [agents, setAgents] = useState<string[]>(persona?.agents ?? []);
    const [maxToolCalls, setMaxToolCalls] = useState(
        persona?.maxToolCalls ?? 10,
    );
    const [agentDescription, setAgentDescription] = useState(
        persona?.agentConfig?.description ?? '',
    );
    const [agentLoopType, setAgentLoopType] = useState(
        persona?.agentConfig?.loopType ?? 'interleavedThinking',
    );

    // Reset form state when persona changes (e.g., navigating between personas)
    // We intentionally only depend on persona?.key to reset when switching personas,
    // not when individual fields change (which would fight with user edits)
    // biome-ignore lint/correctness/useExhaustiveDependencies: intentional - reset only on persona identity change
    useEffect(() => {
        setTitle(persona?.title ?? '');
        setModel(persona?.model ?? '');
        setSystemPrompt(persona?.systemPrompt ?? '');
        setPromptSuffix(persona?.promptSuffix ?? '');
        setImportByDefault(persona?.importByDefault ?? false);
        setFeatures(persona?.features ?? []);
        setEnabledTools(persona?.tools ?? []);
        setSkills(persona?.skills ?? DEFAULT_SKILLS);
        setSandbox(persona?.sandbox);
        setAgents(persona?.agents ?? []);
        setMaxToolCalls(persona?.maxToolCalls ?? 10);
        setAgentDescription(persona?.agentConfig?.description ?? '');
        setAgentLoopType(
            persona?.agentConfig?.loopType ?? 'interleavedThinking',
        );
    }, [persona?.key]);

    // Get available features for the selected model
    const selectedModel = useMemo(
        () => models.find((m) => m.id === model),
        [models, model],
    );
    const availableFeatures = selectedModel?.features ?? [];

    const instance = useOptionalInstance()?.data;
    // Skills that exist on this instance
    const instanceSkills = instance?.skills ?? [];
    // Tools that are enabled without being selected, and the skills that
    // enable them; must match what toolsForPersona() does on server
    const toolsFromSkills = useMemo(() => {
        const result: Record<string, string[]> = {};
        if (!skills.enableTools) {
            return result;
        }
        for (const skill of instanceSkills) {
            if (!isSkillDiscoverable(skills, skill.name)) {
                continue;
            }
            for (const tool of skill.allowedTools) {
                result[tool] = [...(result[tool] ?? []), skill.name];
            }
        }
        return result;
    }, [instanceSkills, skills]);
    // Server refuses to generate if these are used without sandbox
    const needsSandbox =
        enabledTools.length > 0 ||
        instanceSkills.some((skill) => isSkillDiscoverable(skills, skill.name));

    // Sandboxes that admin has configured
    const instanceSandboxes = instance?.sandboxes ?? [];
    // Persona may refer to a sandbox that has since been removed
    const sandboxMissing =
        !!sandbox &&
        !!instance &&
        !instanceSandboxes.some((s) => s.id === sandbox);
    const sandboxOptions = [
        { value: NO_SANDBOX, label: 'None' },
        ...instanceSandboxes.map((s) => ({
            value: s.id,
            label: s.displayName,
        })),
        ...(sandboxMissing
            ? [{ value: sandbox, label: `Unavailable (${sandbox})` }]
            : []),
    ];

    // Sandbox is shown among features, though it is configured separately
    const showSandbox =
        instanceSandboxes.length > 0 ||
        !!sandbox ||
        (needsSandbox && !!instance);
    const sandboxDescription = (): {
        description: string | null;
        descriptionTone?: 'warning';
    } => {
        if (sandboxMissing) {
            return {
                description:
                    'This sandbox no longer exists, please choose another one!',
                descriptionTone: 'warning',
            };
        }
        if (needsSandbox && !sandbox && instance) {
            return {
                description:
                    'Skill and tool usage requires a sandbox to be enabled.',
                descriptionTone: 'warning',
            };
        }
        if (!sandbox) {
            return {
                description:
                    "The model can't run code or use skills and tools.",
            };
        }
        return {
            description:
                instanceSandboxes.find((s) => s.id === sandbox)?.description ??
                'The model can run code in this sandbox to use skills and tools.',
        };
    };

    const updateFeature = (
        featureId: string,
        value: boolean | number | string,
    ) => {
        const existing = features.find((f) => f.feature === featureId);
        if (existing) {
            setFeatures(
                features.map((f) =>
                    f.feature === featureId ? { feature: featureId, value } : f,
                ),
            );
        } else {
            setFeatures([...features, { feature: featureId, value }]);
        }
    };

    const removeFeature = (featureId: string) => {
        setFeatures(features.filter((f) => f.feature !== featureId));
    };

    const enableTool = (toolId: string) => {
        setEnabledTools([...enabledTools, { tool: toolId, options: {} }]);
    };

    const disableTool = (toolId: string) => {
        setEnabledTools(enabledTools.filter((t) => t.tool !== toolId));
    };

    const updateToolOption = (toolId: string, key: string, value: unknown) => {
        setEnabledTools(
            enabledTools.map((t) =>
                t.tool === toolId
                    ? { ...t, options: { ...t.options, [key]: value } }
                    : t,
            ),
        );
    };

    const resetToolOption = (toolId: string, key: string) => {
        setEnabledTools(
            enabledTools.map((t) => {
                if (t.tool !== toolId) return t;
                const { [key]: _, ...rest } = t.options;
                return { ...t, options: rest };
            }),
        );
    };

    const titleInputRef = useRef<HTMLInputElement>(null);
    useAutoFocus(mode === 'create', titleInputRef);
    const { ref: systemPromptRef, adjustHeight: adjustSystemPromptHeight } =
        useAutoExpandingTextarea();
    const { ref: promptSuffixRef, adjustHeight: adjustPromptSuffixHeight } =
        useAutoExpandingTextarea();
    const {
        ref: agentDescriptionRef,
        adjustHeight: adjustAgentDescriptionHeight,
    } = useAutoExpandingTextarea();

    // Track which optional fields are expanded
    const [showSystemPrompt, setShowSystemPrompt] = useState(
        !!(persona?.systemPrompt ?? ''),
    );
    const [showPromptSuffix, setShowPromptSuffix] = useState(
        !!(persona?.promptSuffix ?? ''),
    );

    // Reset visibility when persona changes
    // biome-ignore lint/correctness/useExhaustiveDependencies: intentional - reset only on persona identity change
    useEffect(() => {
        setShowSystemPrompt(!!(persona?.systemPrompt ?? ''));
        setShowPromptSuffix(!!(persona?.promptSuffix ?? ''));
    }, [persona?.key]);

    // Adjust textarea heights when content changes or on initial load
    useEffect(() => {
        adjustSystemPromptHeight();
        adjustPromptSuffixHeight();
        adjustAgentDescriptionHeight();
    }, [
        adjustSystemPromptHeight,
        adjustPromptSuffixHeight,
        adjustAgentDescriptionHeight,
    ]);

    const toggleAgent = (agentKey: string) => {
        setAgents((prev) =>
            prev.includes(agentKey)
                ? prev.filter((k) => k !== agentKey)
                : [...prev, agentKey],
        );
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();

        if (!title.trim() || !model) {
            return;
        }
        if (personaType === 'agent' && !agentDescription.trim()) {
            return;
        }

        const newPersona: Persona = {
            key: persona?.key ?? crypto.randomUUID(),
            title: title.trim(),
            model,
            type: personaType,
            systemPrompt: systemPrompt.trim() || null,
            promptSuffix: promptSuffix.trim() || null,
            importByDefault: showImportByDefault ? importByDefault : null,
            features,
            tools: enabledTools,
            skills,
            sandbox,
            agents: personaType === 'preset' ? agents : [],
            maxToolCalls,
            agentCallMode: 'tool',
            agentConfig:
                personaType === 'agent'
                    ? {
                          description: agentDescription.trim(),
                          loopType: agentLoopType,
                      }
                    : undefined,
        };

        onSave?.(newPersona);
    };

    return (
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
            <PaneContent>
                <SettingsSection>
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Title" htmlFor="title">
                            <input
                                ref={titleInputRef}
                                id="title"
                                type="text"
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                disabled={isReadOnly}
                                placeholder="Enter preset title"
                                className={cn(
                                    'w-full',
                                    inputClass('md', isReadOnly),
                                )}
                                required
                            />
                        </Field>
                        <Field label="Model" htmlFor="model">
                            <ModelPicker
                                id="model"
                                models={models}
                                value={model}
                                onChange={setModel}
                                disabled={isReadOnly}
                            />
                        </Field>
                    </div>
                    {showImportByDefault && (
                        <CheckboxField
                            id="importByDefault"
                            label="Auto-sync to new spaces"
                            checked={importByDefault}
                            onChange={setImportByDefault}
                            disabled={isReadOnly}
                        />
                    )}
                </SettingsSection>

                {personaType === 'agent' && (
                    <SettingsSection>
                        <Field
                            label="Description"
                            htmlFor="agentDescription"
                            description="Shown to models that call this agent"
                        >
                            <textarea
                                ref={agentDescriptionRef}
                                id="agentDescription"
                                value={agentDescription}
                                onChange={(e) => {
                                    setAgentDescription(e.target.value);
                                    adjustAgentDescriptionHeight();
                                }}
                                disabled={isReadOnly}
                                placeholder="Describe the agent's purpose and when to use it"
                                rows={2}
                                className={cn(
                                    'w-full resize-none overflow-hidden',
                                    inputClass('md', isReadOnly),
                                )}
                                required
                            />
                        </Field>
                        <Field label="Loop Type" htmlFor="agentLoopType">
                            <Select
                                id="agentLoopType"
                                options={[
                                    {
                                        value: 'interleavedThinking',
                                        label: 'Interleaved Thinking',
                                    },
                                ]}
                                value={agentLoopType}
                                onChange={(v) =>
                                    setAgentLoopType(v as typeof agentLoopType)
                                }
                                disabled={isReadOnly}
                            />
                        </Field>
                    </SettingsSection>
                )}

                {(!isReadOnly || systemPrompt || promptSuffix) && (
                    <SettingsSection>
                        <CollapsibleTextarea
                            id="systemPrompt"
                            label="System Prompt"
                            value={systemPrompt}
                            onChange={setSystemPrompt}
                            onAdjustHeight={adjustSystemPromptHeight}
                            isExpanded={showSystemPrompt}
                            onExpand={() => setShowSystemPrompt(true)}
                            onCollapse={() => {
                                setSystemPrompt('');
                                setShowSystemPrompt(false);
                            }}
                            disabled={isReadOnly}
                            placeholder="Enter system prompt"
                            textareaRef={systemPromptRef}
                        />

                        <CollapsibleTextarea
                            id="promptSuffix"
                            label="Prompt Suffix"
                            value={promptSuffix}
                            onChange={setPromptSuffix}
                            onAdjustHeight={adjustPromptSuffixHeight}
                            isExpanded={showPromptSuffix}
                            onExpand={() => setShowPromptSuffix(true)}
                            onCollapse={() => {
                                setPromptSuffix('');
                                setShowPromptSuffix(false);
                            }}
                            disabled={isReadOnly}
                            placeholder="Appended to message"
                            textareaRef={promptSuffixRef}
                        />
                    </SettingsSection>
                )}

                {(availableFeatures.length > 0 || showSandbox) && (
                    <SettingsSection title="Features">
                        {availableFeatures.length > 0 && (
                            <FeatureList
                                features={availableFeatures}
                                values={features}
                                onUpdate={updateFeature}
                                onRemove={removeFeature}
                                isReadOnly={isReadOnly}
                            />
                        )}
                        {showSandbox && (
                            <InlineField
                                label="Sandbox"
                                htmlFor="sandbox"
                                {...sandboxDescription()}
                            >
                                <div className={INPUT_WIDTHS.SELECT}>
                                    <Select
                                        id="sandbox"
                                        size="sm"
                                        options={sandboxOptions}
                                        value={sandbox ?? NO_SANDBOX}
                                        onChange={(v) =>
                                            setSandbox(
                                                v === NO_SANDBOX
                                                    ? undefined
                                                    : v,
                                            )
                                        }
                                        disabled={
                                            isReadOnly ||
                                            sandboxOptions.length < 2
                                        }
                                    />
                                </div>
                            </InlineField>
                        )}
                    </SettingsSection>
                )}

                {instanceSkills.length > 0 && (
                    <SettingsSection title="Skills">
                        <SkillList
                            skills={instanceSkills}
                            value={skills}
                            onChange={setSkills}
                            isReadOnly={isReadOnly}
                        />
                    </SettingsSection>
                )}

                {tools.length > 0 && (
                    <SettingsSection title="Tools">
                        <ToolList
                            tools={tools}
                            values={enabledTools}
                            enabledBySkills={toolsFromSkills}
                            onEnable={enableTool}
                            onDisable={disableTool}
                            onUpdateOption={updateToolOption}
                            onResetOption={resetToolOption}
                            isReadOnly={isReadOnly}
                        />
                    </SettingsSection>
                )}

                {personaType === 'preset' && (
                    <SettingsSection title="Agents">
                        <AgentList
                            availableAgents={availableAgents}
                            selectedAgents={agents}
                            onToggle={toggleAgent}
                            isReadOnly={isReadOnly}
                        />
                    </SettingsSection>
                )}

                <SettingsSection>
                    <Field label="Max Tool Calls" htmlFor="maxToolCalls">
                        <input
                            id="maxToolCalls"
                            type="number"
                            min={1}
                            value={maxToolCalls}
                            onChange={(e) =>
                                setMaxToolCalls(
                                    Math.max(
                                        1,
                                        Number.parseInt(e.target.value, 10) ||
                                            1,
                                    ),
                                )
                            }
                            disabled={isReadOnly}
                            className={cn(
                                'block',
                                INPUT_WIDTHS.NUMBER,
                                inputClass('md', isReadOnly),
                            )}
                        />
                    </Field>
                </SettingsSection>
            </PaneContent>

            {!isReadOnly && (
                <PaneFooter>
                    {onCancel && <Button onClick={onCancel}>Cancel</Button>}
                    <Button type="submit" variant="primary">
                        {mode === 'create' ? 'Create' : 'Save'}
                    </Button>
                </PaneFooter>
            )}
        </form>
    );
}
