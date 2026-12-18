import type { SkillsConfig } from '@/config/schema';
import type { SkillMetadata } from '@/llm/skill/types';
import { CHECKBOX_CLASS, SPACING } from '../styles';
import { CheckboxField, SegmentedField } from '../ui';
import { PickerList } from './picker-list';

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

const AUTOLOAD_HELP = 'Load the skill by default. Beware of context bloat!';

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

    /**
     * Selects or deselects a skill. Only the list of current discovery mode is
     * changed, so a skill whose selection matches the mode's default is in
     * neither list and follows the mode.
     */
    const setDiscoverable = (name: string, discoverable: boolean) => {
        const listed =
            value.discovery === 'opt-in' ? discoverable : !discoverable;
        const list = value.discovery === 'opt-in' ? 'allow' : 'deny';
        onChange({
            ...value,
            [list]: listed
                ? withName(value[list], name)
                : without(value[list], name),
            // Skill that is not discoverable can't be loaded either
            autoload: discoverable
                ? value.autoload
                : without(value.autoload, name),
        });
    };

    /**
     * Changes discovery mode. This resets selection of all skills to the new
     * mode's default.
     */
    const setDiscovery = (discovery: SkillsConfig['discovery']) => {
        if (discovery === value.discovery) {
            return;
        }
        onChange({
            ...value,
            discovery,
            allow: [],
            deny: [],
            // In opt-in mode, autoloaded skills would stay discoverable
            autoload: discovery === 'opt-in' ? [] : value.autoload,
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
            <SegmentedField
                name="skills-discovery"
                label="Available skills"
                value={value.discovery}
                onChange={setDiscovery}
                disabled={isReadOnly}
                options={[
                    {
                        value: 'opt-in',
                        label: 'Selected',
                        description:
                            'The model can only use skills you select.',
                    },
                    {
                        value: 'opt-out',
                        label: 'All',
                        description:
                            'The model can use all skills by default. You can disable individual skills.',
                    },
                ]}
            />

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

            <CheckboxField
                id="skills-enable-tools"
                label="Enable tools used by available skills"
                description="Recommended. If disabled, some skills may not work right."
                checked={value.enableTools}
                onChange={(enableTools) => onChange({ ...value, enableTools })}
                disabled={isReadOnly}
            />
        </div>
    );
}
