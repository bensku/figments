import { type ToolSet, tool } from 'ai';
import z from 'zod';
import type { ToolDef } from '../tool/define';
import type { SkillSet } from '.';
import { renderSkillInstructions, skillDir } from './render';

/**
 * Creates the tool that the LLM uses to load skills. The model could read
 * skills from sandbox itself, but a dedicated tool is harder to overlook
 * and produces better errors when given a nonexistent skill name.
 * @param skills Skills of the persona.
 * @param tools Tools available to the model; skills include signatures of
 * the ones they use.
 * @returns AI SDK tools. Empty if there are no skills for the model to load.
 */
export function skillTools(skills: SkillSet, tools: ToolDef[]): ToolSet {
    // Autoloaded skills are already in system prompt
    const loadable = skills.discoverable.filter(
        (skill) => !skills.autoload.includes(skill),
    );
    const names = loadable.map((skill) => skill.name);
    if (names.length === 0) {
        return {};
    }

    return {
        load_skill: tool({
            description:
                'Loads a skill: returns its instructions and how to call the tools it uses. Call this before you do a task that a skill covers, then follow the instructions.',
            inputSchema: z.object({
                name: z.enum(names).describe('Name of the skill to load.'),
            }),
            execute: async ({ name }) => {
                const skill = loadable.find((skill) => skill.name === name);
                if (!skill) {
                    // Schema should prevent this, but not all providers enforce it
                    throw new Error(
                        `skill ${name} does not exist; discoverable skills: ${names.join(', ')}`,
                    );
                }
                const dir = skillDir(skill.name);
                return `This is \`${dir}/SKILL.md\`. Files it mentions are in \`${dir}\` in your sandbox.\n\n${renderSkillInstructions(skill, tools)}`;
            },
        }),
    };
}
