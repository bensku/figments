import {
    createContext,
    type ReactNode,
    useContext,
    useEffect,
    useState,
} from 'react';
import type z from 'zod';
import type { ModelPrivacy, ModelRegion, PersonaConfig } from '@/config/schema';
import type { Feature } from '@/llm/feature';
import type { SkillMetadata } from '@/llm/skill/types';
import type { ToolMeta } from '@/llm/tool/types';

type Persona = z.output<typeof PersonaConfig>;

export interface Model {
    id: string;
    displayName: string;
    /**
     * Who made the model, e.g. anthropic or moonshotai (not the provider).
     */
    vendor?: string;
    /**
     * Expected privacy, or undefined if unknown.
     */
    privacy?: ModelPrivacy;
    /**
     * Where prompts are processed, or undefined if anywhere.
     */
    region?: ModelRegion;
    features: Feature[];
}

/**
 * Sandbox that admin has configured for personas to use.
 */
export interface SandboxInfo {
    id: string;
    displayName: string;
    description?: string;
}

interface InstanceData {
    /**
     * Whether server is in development mode.
     */
    dev: boolean;
    personas: Persona[];
    models: Model[];
    tools: ToolMeta[];
    skills: SkillMetadata[];
    sandboxes: SandboxInfo[];
}

interface InstanceContextValue {
    data: InstanceData | null;
    loading: boolean;
}

const InstanceContext = createContext<InstanceContextValue | null>(null);

interface InstanceProviderProps {
    children: ReactNode;
}

export function InstanceProvider({ children }: InstanceProviderProps) {
    const [data, setData] = useState<InstanceData | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        Promise.all([
            fetch('/api/instance/info').then((res) => {
                if (!res.ok) throw new Error('Failed to fetch instance info');
                return res.json() as Promise<{ dev: boolean }>;
            }),
            fetch('/api/instance/personas').then((res) => {
                if (!res.ok)
                    throw new Error('Failed to fetch instance personas');
                return res.json() as Promise<Persona[]>;
            }),
            fetch('/api/instance/models').then((res) => {
                if (!res.ok) throw new Error('Failed to fetch instance models');
                return res.json() as Promise<Model[]>;
            }),
            fetch('/api/instance/tools').then((res) => {
                if (!res.ok) throw new Error('Failed to fetch instance tools');
                return res.json() as Promise<ToolMeta[]>;
            }),
            fetch('/api/instance/skills').then((res) => {
                if (!res.ok) throw new Error('Failed to fetch instance skills');
                return res.json() as Promise<SkillMetadata[]>;
            }),
            fetch('/api/instance/sandboxes').then((res) => {
                if (!res.ok)
                    throw new Error('Failed to fetch instance sandboxes');
                return res.json() as Promise<SandboxInfo[]>;
            }),
        ])
            .then(([info, personas, models, tools, skills, sandboxes]) =>
                setData({
                    dev: info.dev,
                    personas,
                    models,
                    tools,
                    skills,
                    sandboxes,
                }),
            )
            .catch(console.error)
            .finally(() => setLoading(false));
    }, []);

    return (
        <InstanceContext.Provider value={{ data, loading }}>
            {children}
        </InstanceContext.Provider>
    );
}

export function useInstance() {
    const context = useContext(InstanceContext);
    if (!context) {
        throw new Error('useInstance must be used within an InstanceProvider');
    }
    return context;
}

/**
 * Like useInstance, but returns null instead of throwing when outside InstanceProvider.
 * Used by hooks that need to work both with and without an instance
 * (e.g. usePersonas in shared space contexts).
 */
export function useOptionalInstance() {
    return useContext(InstanceContext);
}
