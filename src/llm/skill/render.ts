import type { ToolDef } from '../tool/define';
import { toolSignature } from '../tool/signature';
import type { Skill } from '.';

const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;

/**
 * Directory inside sandbox that has a directory for each skill.
 */
export const SKILLS_DIR = '/skills';

/**
 * Gets path of a skill's directory inside sandbox.
 * @param name Skill name.
 */
export function skillDir(name: string): string {
    return `${SKILLS_DIR}/${name}`;
}

/**
 * Renders SKILL.md of a skill as it is written to sandbox: the original
 * file, followed by signatures of the tools that the skill uses. With them,
 * a model that has read the skill knows how to call its tools.
 * @param skill Skill.
 * @param tools Tools available to the model. Tools that the skill
 * recommends but that are not available are left out.
 * @returns Content of SKILL.md, including frontmatter. Empty if the skill
 * has no SKILL.md.
 */
export function renderSkillMd(skill: Skill, tools: ToolDef[]): string {
    const file = skill.files['SKILL.md'];
    if (!file) {
        return '';
    }
    const text = new TextDecoder().decode(file).trimEnd();

    const used = tools.filter((tool) => skill.allowedTools.includes(tool.name));
    if (used.length === 0) {
        return `${text}\n`;
    }
    const signatures = used.map(toolSignature).join('\n\n');
    return `${text}

## Tool signatures
Exact signatures of the tools this skill uses. Call them in the \`js\` tool.

\`\`\`ts
${signatures}
\`\`\`
`;
}

/**
 * Renders what the model needs from SKILL.md of a skill. Like
 * {@link renderSkillMd}, but without the frontmatter, which is for Figments.
 * @param skill Skill.
 * @param tools Tools available to the model.
 * @returns Skill instructions.
 */
export function renderSkillInstructions(
    skill: Skill,
    tools: ToolDef[],
): string {
    return renderSkillMd(skill, tools).replace(FRONTMATTER, '').trim();
}
