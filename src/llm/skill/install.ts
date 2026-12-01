import { posix } from 'node:path';
import type { Sandbox } from '@/sandbox/api';
import type { ToolDef } from '../tool/define';
import type { Skill } from '.';
import { renderSkillMd, SKILLS_DIR, skillDir } from './render';

/**
 * Writes skills to sandbox.
 * @param sandbox Sandbox.
 * @param skills Skills to write.
 * @param tools Tools that are available to code in the sandbox. Signatures
 * of the tools that a skill uses are added to its SKILL.md.
 */
export async function installSkills(
    sandbox: Sandbox,
    skills: Skill[],
    tools: ToolDef[],
) {
    // Sandbox may be forked from a checkpoint that had different skills
    await sandbox.runShell(`rm -rf ${SKILLS_DIR}`);
    await sandbox.mkdirs(SKILLS_DIR);

    // Write skills to sandbox disk in parallel
    const encoder = new TextEncoder();
    await Promise.all(
        skills.map(async (skill) => {
            const dir = skillDir(skill.name);
            // Writing a file does not create its parent directories
            const dirs = new Set(
                Object.keys(skill.files).map((path) =>
                    posix.dirname(`${dir}/${path}`),
                ),
            );
            for (const subdir of dirs) {
                await sandbox.mkdirs(subdir);
            }
            for (const [path, file] of Object.entries(skill.files)) {
                // Skills are trusted, don't care about path traversal within sandbox
                await sandbox.writeFile(
                    `${dir}/${path}`,
                    path === 'SKILL.md'
                        ? encoder.encode(renderSkillMd(skill, tools))
                        : file,
                );
            }
        }),
    );
}
