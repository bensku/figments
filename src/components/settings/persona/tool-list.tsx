import type { ToolConfig } from '@/config/schema';
import type { ToolMeta } from '@/llm/tool/types';
import { PickerList } from './picker-list';
import { ToolFieldControl } from './tool-controls';

interface ToolListProps {
    tools: ToolMeta[];
    values: ToolConfig[];
    /**
     * Tools that are enabled even if they are not selected, because skills
     * use them; names of those skills by tool id.
     */
    enabledBySkills?: Record<string, string[]>;
    onEnable: (toolId: string) => void;
    onDisable: (toolId: string) => void;
    onUpdateOption: (toolId: string, key: string, value: unknown) => void;
    onResetOption: (toolId: string, key: string) => void;
    isReadOnly: boolean;
}

/**
 * Shortens a tool description to its first line.
 */
function summary(description: string): string {
    return description.trim().split('\n', 1)[0] ?? '';
}

export function ToolList({
    tools,
    values,
    enabledBySkills = {},
    onEnable,
    onDisable,
    onUpdateOption,
    onResetOption,
    isReadOnly,
}: ToolListProps) {
    const getToolConfig = (toolId: string): ToolConfig | undefined => {
        return values.find((t) => t.tool === toolId);
    };

    const isToolEnabled = (toolId: string): boolean => {
        return values.some((t) => t.tool === toolId);
    };

    const getFieldValue = (
        toolId: string,
        field: ToolMeta['fields'][number],
    ): unknown => {
        const config = getToolConfig(toolId);
        if (config && field.key in config.options) {
            return config.options[field.key];
        }
        return field.default;
    };

    const isFieldCustomized = (toolId: string, fieldKey: string): boolean => {
        const config = getToolConfig(toolId);
        return config ? fieldKey in config.options : false;
    };

    return (
        <PickerList
            id="tool"
            noun="tools"
            isReadOnly={isReadOnly}
            onToggle={(toolId, checked) =>
                checked ? onEnable(toolId) : onDisable(toolId)
            }
            items={tools.map((tool) => {
                const enabled = isToolEnabled(tool.id);
                const skills =
                    !enabled && Object.hasOwn(enabledBySkills, tool.id)
                        ? (enabledBySkills[tool.id] ?? [])
                        : [];
                const skillNote =
                    skills.length > 0
                        ? `Enabled by ${skills.length === 1 ? 'skill' : 'skills'} ${skills.join(', ')}.`
                        : undefined;
                return {
                    id: tool.id,
                    name: tool.id,
                    description: summary(tool.description),
                    checked: enabled,
                    implied: skills.length > 0,
                    expandOnCheck: tool.fields.length > 0,
                    badges: skillNote
                        ? [{ label: 'via skill', title: skillNote }]
                        : [],
                    details: (
                        <>
                            {skillNote && (
                                <p className="text-xs text-gray-400">
                                    {skillNote}
                                    {tool.fields.length > 0 &&
                                        ' Select to change its options.'}
                                </p>
                            )}
                            {enabled && tool.fields.length > 0 && (
                                <div className="pl-2 border-l border-gray-200 space-y-2">
                                    {tool.fields.map((field) => (
                                        <ToolFieldControl
                                            key={field.key}
                                            field={field}
                                            value={getFieldValue(
                                                tool.id,
                                                field,
                                            )}
                                            isCustomized={isFieldCustomized(
                                                tool.id,
                                                field.key,
                                            )}
                                            onChange={(value) =>
                                                onUpdateOption(
                                                    tool.id,
                                                    field.key,
                                                    value,
                                                )
                                            }
                                            onReset={() =>
                                                onResetOption(
                                                    tool.id,
                                                    field.key,
                                                )
                                            }
                                            disabled={isReadOnly}
                                        />
                                    ))}
                                </div>
                            )}
                        </>
                    ),
                };
            })}
        />
    );
}
