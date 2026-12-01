import { Select } from '@/components/ui/select';
import type { SkillsConfig } from '@/config/schema';
import type { SkillMetadata } from '@/llm/skill/types';
import { PickerList } from './picker-list';
import { SPACING } from './styles';

interface SkillListProps {
    /**
     * Skills that exist on this instance.
     */
    skills: SkillMetadata[];
    value: SkillsConfig;
    onChange: (value: SkillsConfig) => void;
    isReadOnly: boolean;
}

/**
 * Default skill configuration, for personas that don't have one yet.
 */
export const DEFAULT_SKILLS: SkillsConfig = {
    discovery: 'opt-in',
    allow: [],
    deny: [],
    autoload: [],
    enableTools: true,
};

/**
 * Checks if a persona with given configuration can discover a skill. Must
 * match what skillsForPersona() does on server.
 */
export function isSkillDiscoverable(
    config: SkillsConfig,
    name: string,
): boolean {
    return config.discovery === 'opt-out'
        ? !config.deny.includes(name)
        : config.allow.includes(name) || config.autoload.includes(name);
}

const CHECKBOX_CLASS =
    'w-3.5 h-3.5 text-blue-600 border-gray-300 rounded focus:ring-blue-500';

const AUTOLOAD_HELP =
    "Puts the skill's instructions in the system prompt. Otherwise, the model loads the skill when it needs it.";

export function SkillList({
    skills,
    value,
    onChange,
    isReadOnly,
}: SkillListProps) {
    const without = (names: string[], name: string) =>
        names.filter((n) => n !== name);
    const withName = (names: string[], name: string) =>
        names.includes(name) ? names : [...names, name];

    const setDiscoverable = (name: string, discoverable: boolean) => {
        onChange({
            ...value,
            // Both lists are kept up to date, so that switching discovery mode
            // doesn't bring back skills that were turned off
            allow: discoverable
                ? withName(value.allow, name)
                : without(value.allow, name),
            deny: discoverable
                ? without(value.deny, name)
                : withName(value.deny, name),
            // Skill that is not discoverable can't be loaded either
            autoload: discoverable
                ? value.autoload
                : without(value.autoload, name),
        });
    };

    const setAutoload = (name: string, autoload: boolean) => {
        onChange({
            ...value,
            autoload: autoload
                ? withName(value.autoload, name)
                : without(value.autoload, name),
        });
    };

    return (
        <div className={SPACING.SECTION_GAP}>
            <div className="flex items-center gap-2">
                <label
                    htmlFor="skills-discovery"
                    className="text-xs text-gray-700 flex-1"
                >
                    Discoverable skills
                </label>
                <div className="w-44">
                    <Select
                        id="skills-discovery"
                        size="sm"
                        options={[
                            { value: 'opt-in', label: 'Only selected' },
                            {
                                value: 'opt-out',
                                label: 'All, unless deselected',
                            },
                        ]}
                        value={value.discovery}
                        onChange={(discovery) =>
                            onChange({
                                ...value,
                                discovery:
                                    discovery as SkillsConfig['discovery'],
                            })
                        }
                        disabled={isReadOnly}
                    />
                </div>
            </div>

            <PickerList
                id="skill"
                noun="skills"
                isReadOnly={isReadOnly}
                onToggle={setDiscoverable}
                items={skills.map((skill) => {
                    const discoverable = isSkillDiscoverable(value, skill.name);
                    const autoload =
                        discoverable && value.autoload.includes(skill.name);
                    return {
                        id: skill.name,
                        name: skill.name,
                        description: skill.description,
                        checked: discoverable,
                        keywords: skill.allowedTools,
                        badges: autoload
                            ? [
                                  {
                                      label: 'always loaded',
                                      title: AUTOLOAD_HELP,
                                  },
                              ]
                            : [],
                        details: (
                            <>
                                {skill.allowedTools.length > 0 && (
                                    <p className="text-xs text-gray-400">
                                        Uses tools:{' '}
                                        <span className="font-mono">
                                            {skill.allowedTools.join(', ')}
                                        </span>
                                    </p>
                                )}
                                {discoverable && (
                                    <div className="flex items-center gap-2">
                                        <input
                                            id={`skill-autoload-${skill.name}`}
                                            type="checkbox"
                                            checked={autoload}
                                            onChange={(e) =>
                                                setAutoload(
                                                    skill.name,
                                                    e.target.checked,
                                                )
                                            }
                                            disabled={isReadOnly}
                                            className={CHECKBOX_CLASS}
                                        />
                                        <label
                                            htmlFor={`skill-autoload-${skill.name}`}
                                            className="text-xs text-gray-600"
                                            title={AUTOLOAD_HELP}
                                        >
                                            Always loaded
                                        </label>
                                    </div>
                                )}
                            </>
                        ),
                    };
                })}
            />

            <div className="flex items-center gap-2">
                <input
                    id="skills-enable-tools"
                    type="checkbox"
                    checked={value.enableTools}
                    onChange={(e) =>
                        onChange({ ...value, enableTools: e.target.checked })
                    }
                    disabled={isReadOnly}
                    className={CHECKBOX_CLASS}
                />
                <label
                    htmlFor="skills-enable-tools"
                    className="text-xs text-gray-700"
                    title="If off, skills only work when the tools they use are enabled below."
                >
                    Enable tools that discoverable skills use
                </label>
            </div>
        </div>
    );
}
