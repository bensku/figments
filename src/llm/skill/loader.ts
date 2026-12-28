import type { Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import z from 'zod';
import { CONFIG } from '@/config';
// Not from tool/api, because tools must be registered before skills are loaded
import { hasTool } from '../tool';
import type { Skill, SkillMetadata } from '.';

const SkillFrontmatter = z.object({
    name: z.string().regex(/^[a-z0-9-]+$/),
    description: z.string(),
    'allowed-tools': z.string().default(''),
});

/**
 * Parses YAML frontmatter of a SKILL.md file.
 * @param text Content of SKILL.md.
 * @param path Path of SKILL.md, for error messages.
 * @returns Skill metadata.
 */
export function parseSkillMetadata(text: string, path: string): SkillMetadata {
    const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
    if (!match) {
        throw new Error(`${path}: missing frontmatter`);
    }
    const result = SkillFrontmatter.safeParse(Bun.YAML.parse(match[1] ?? ''));
    if (!result.success) {
        throw new Error(
            `${path}: invalid frontmatter:\n${z.prettifyError(result.error)}`,
        );
    }
    return {
        name: result.data.name,
        description: result.data.description,
        allowedTools: result.data['allowed-tools'].split(/\s+/).filter(Boolean),
    };
}

/**
 * Loads a skill from its directory.
 * @param dir Skill directory, which must contain SKILL.md.
 * @returns The skill.
 */
async function loadSkill(dir: string): Promise<Skill> {
    const skillMd = join(dir, 'SKILL.md');
    const metadata = parseSkillMetadata(
        await Bun.file(skillMd).text(),
        skillMd,
    );

    const files: Record<string, Uint8Array> = {};
    const entries = await readdir(dir, {
        recursive: true,
        withFileTypes: true,
    });
    for (const entry of entries) {
        if (entry.isFile()) {
            const path = join(entry.parentPath, entry.name);
            files[relative(dir, path)] = await Bun.file(path).bytes();
        }
    }
    return { ...metadata, files };
}

/**
 * Loads skills from a directory. For example format, see repo root's skills dir.
 * Each subdirectory containing SKILL.md is a skill; others are ignored.
 * @param dir Path to skills directory.
 * @returns Discovered skills. If directory doesn't exist, there are none.
 * @throws Error If a skill is invalid.
 */
export async function loadSkillsFromDir(dir: string): Promise<Skill[]> {
    let entries: Dirent[];
    try {
        entries = await readdir(dir, { withFileTypes: true });
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
            return [];
        }
        throw e;
    }

    const skills: Skill[] = [];
    for (const entry of entries) {
        if (!entry.isDirectory()) {
            continue;
        }
        const skillDir = join(dir, entry.name);
        if (!(await Bun.file(join(skillDir, 'SKILL.md')).exists())) {
            continue;
        }
        const skill = await loadSkill(skillDir);
        // Skills are installed to sandbox by name, so avoid surprises
        if (skill.name !== entry.name) {
            throw new Error(
                `${skillDir}: skill name ${skill.name} does not match directory name`,
            );
        }
        skills.push(skill);
    }
    return skills;
}

/**
 * Checks if all tools that a skill uses exist on this instance. Tools may be
 * missing e.g. because they have not been configured, or are only for
 * development. Instructions of the skill would be misleading without them.
 */
function hasRequiredTools(skill: Skill): boolean {
    const missing = skill.allowedTools.filter((name) => !hasTool(name));
    if (missing.length > 0) {
        // Usually intentional, but this could also be a typo in the skill
        console.info(
            `Skill ${skill.name} is disabled, because these tools are not available: ${missing.join(', ')}`,
        );
    }
    return missing.length === 0;
}

/**
 * Loads skills from directories specified in instance configuration.
 * @returns Discovered skills, except those whose tools are not available.
 * @throws Error If a skill is invalid, or two skills share a name.
 */
export async function loadInstanceSkills(): Promise<Skill[]> {
    const skills = (
        await Promise.all(CONFIG.skills.loadDirectories.map(loadSkillsFromDir))
    )
        .flat()
        .filter(hasRequiredTools);
    const seen = new Set<string>();
    for (const skill of skills) {
        if (seen.has(skill.name)) {
            throw new Error(`multiple skills named ${skill.name}`);
        }
        seen.add(skill.name);
    }
    return skills;
}

// TODO other skill loaders
