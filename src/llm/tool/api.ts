import z from 'zod';
import type { Persona } from '@/tables/persona';
import type { Skill } from '../skill';
import type { ToolDef } from './define';
import type { ToolFieldMeta, ToolMeta } from './types';

export const ALL_TOOLS: ToolDef[] = [];
const TOOL_MAP: Map<string, ToolDef> = new Map();

/**
 * Defines a tool and registers it, so that personas can enable it.
 * @param tool Tool definition.
 * @returns The tool definition.
 */
export function registerTool<
    I extends z.ZodType,
    O extends z.ZodType,
    C extends z.ZodObject = z.ZodObject<Record<string, never>>,
>(tool: ToolDef<I, O, C>): ToolDef<I, O, C> {
    if (TOOL_MAP.has(tool.name)) {
        throw new Error(`tool ${tool.name} is already registered`);
    }
    // Type parameters are only needed for implementing execute
    const def = tool as unknown as ToolDef;
    ALL_TOOLS.push(def);
    TOOL_MAP.set(tool.name, def);
    return tool;
}

/**
 * Checks if a tool exists on this instance.
 * @param name Tool name.
 */
export function hasTool(name: string): boolean {
    return TOOL_MAP.has(name);
}

/**
 * Local tools of a persona.
 */
export interface PersonaTools {
    /**
     * All tools available to the persona, including those that were enabled
     * only because a skill uses them.
     */
    tools: ToolDef[];

    /**
     * Subset of tools that the persona explicitly enables. Tools that only
     * skills brought in are not here; the skills document them instead.
     */
    explicit: ToolDef[];

    /**
     * Unvalidated configurations of tools, by tool name.
     */
    configs: Record<string, unknown>;
}

/**
 * Gets local tools for given persona.
 * @param persona Persona.
 * @param skills Skills available to LLM.
 * @returns Tools and their configurations, possibly none.
 */
export function toolsForPersona(
    persona: Persona,
    skills: Skill[],
): PersonaTools {
    const tools = new Map<string, ToolDef>();
    const configs: Record<string, unknown> = {};

    // By default, add tools used by skills
    // Skills CANNOT set options for tools!
    if (persona.skills.enableTools) {
        for (const skill of skills) {
            for (const name of skill.allowedTools) {
                const tool = TOOL_MAP.get(name);
                if (!tool) {
                    console.warn(
                        'Tool',
                        name,
                        'recommended by skill',
                        skill.name,
                        'does not exist',
                    );
                    continue;
                }
                tools.set(tool.name, tool);
            }
        }
    }

    // Add explicitly enabled tools and their options
    for (const config of persona.tools) {
        const tool = TOOL_MAP.get(config.tool);
        if (!tool) {
            console.warn(
                'Tool',
                config.tool,
                'used by persona',
                persona.key,
                'does not exist',
            );
            continue;
        }
        tools.set(tool.name, tool);
        configs[tool.name] = config.options;
    }

    // Guarantee tool ordering to avoid blowing input caches
    const sorted = tools
        .values()
        .toArray()
        .sort((a, b) => a.name.localeCompare(b.name));
    return {
        tools: sorted,
        // Explicitly enabled tools are exactly the ones that have a config entry
        explicit: sorted.filter((tool) => Object.hasOwn(configs, tool.name)),
        configs,
    };
}

// poking at zod internals, what could go wrong?
function introspectField(key: string, schema: unknown): ToolFieldMeta | null {
    let inner = schema;
    let defaultValue: unknown;
    let description: string | undefined;

    // Capture description from outermost level
    if (
        inner &&
        typeof inner === 'object' &&
        'description' in inner &&
        typeof (inner as { description: unknown }).description === 'string'
    ) {
        description = (inner as { description: string }).description;
    }

    // Unwrap ZodDefault
    if (inner instanceof z.ZodDefault) {
        defaultValue = inner._def.defaultValue;
        inner = inner._def.innerType;
    }

    // Capture description from inner if not found on outer
    if (
        !description &&
        inner &&
        typeof inner === 'object' &&
        'description' in inner &&
        typeof (inner as { description: unknown }).description === 'string'
    ) {
        description = (inner as { description: string }).description;
    }

    if (inner instanceof z.ZodNumber) {
        const isInt =
            'isInt' in inner && (inner as { isInt: unknown }).isInt === true;
        const rawMin =
            'minValue' in inner
                ? ((inner as { minValue: unknown }).minValue as
                      | number
                      | undefined)
                : undefined;
        const rawMax =
            'maxValue' in inner
                ? ((inner as { maxValue: unknown }).maxValue as
                      | number
                      | undefined)
                : undefined;
        // Filter out Zod's implicit bounds (MIN/MAX_SAFE_INTEGER)
        const minValue =
            rawMin != null && rawMin > Number.MIN_SAFE_INTEGER
                ? rawMin
                : undefined;
        const maxValue =
            rawMax != null && rawMax < Number.MAX_SAFE_INTEGER
                ? rawMax
                : undefined;
        return {
            type: isInt ? 'int' : 'number',
            key,
            description,
            default: defaultValue as number | undefined,
            min: minValue,
            max: maxValue,
        };
    }

    if (inner instanceof z.ZodEnum) {
        const enumObj = (inner as { enum: Record<string, string> }).enum;
        return {
            type: 'enum',
            key,
            description,
            default: defaultValue as string | undefined,
            values: Object.values(enumObj),
        };
    }

    if (inner instanceof z.ZodString) {
        return {
            type: 'string',
            key,
            description,
            default: defaultValue as string | undefined,
        };
    }

    if (inner instanceof z.ZodBoolean) {
        return {
            type: 'boolean',
            key,
            description,
            default: defaultValue as boolean | undefined,
        };
    }

    return null;
}

/**
 * Returns metadata for all registered tools, suitable for sending to the client.
 */
export function toolMetadata(): ToolMeta[] {
    return ALL_TOOLS.map((tool) => {
        const fields: ToolFieldMeta[] = [];
        for (const [key, fieldSchema] of Object.entries(
            tool.config?.shape ?? {},
        )) {
            const field = introspectField(key, fieldSchema);
            if (field) {
                fields.push(field);
            }
        }
        return { id: tool.name, description: tool.description, fields };
    });
}
