import type { Persona } from '@/tables/persona';
import { loadInstanceSkills } from './loader';
import type { SkillMetadata } from './types';

export type { SkillMetadata };

export interface Skill extends SkillMetadata {
    /**
     * Files to place in the skill directory inside sandbox.
     * This includes the SKILL.md we extracted other metadata from!
     */
    files: Record<string, Uint8Array>;
}

/**
 * Skills available (if enabled) for all personas on this instance.
 */
export const INSTANCE_SKILLS = await loadInstanceSkills();

/**
 * Everything Figments execution engine needs to know about skills of a persona.
 */
export interface SkillSet {
    /**
     * Skills that the model can discover and load, including the
     * autoloaded ones.
     */
    discoverable: Skill[];
    /**
     * Subset of discoverable skills that are loaded to context automatically.
     */
    autoload: Skill[];
}

/**
 * Gets the discoverable (and automatically loaded) skills for a persona.
 * @param persona Persona.
 * @returns Skill set.
 */
export function skillsForPersona(persona: Persona): SkillSet {
    const allSkills = INSTANCE_SKILLS; // TODO other skill sources/loaders
    const skillMap = new Map<string, Skill>();
    for (const skill of allSkills) {
        skillMap.set(skill.name, skill);
    }

    // Figure out which skills should be discoverable
    let skills: Skill[];
    if (persona.skills.discovery === 'opt-out') {
        skills = allSkills.filter(
            (skill) => !persona.skills.deny.includes(skill.name),
        );
    } else {
        skills = [];
        for (const name of persona.skills.allow) {
            const skill = skillMap.get(name);
            if (skill) {
                skills.push(skill);
            }
        }
    }

    // Resolve autoload skill names to skills. Autoloading a skill also makes
    // it discoverable, unless it is explicitly denied.
    const autoload = [];
    for (const name of persona.skills.autoload) {
        const skill = skillMap.get(name);
        if (!skill) {
            continue;
        }
        if (!skills.includes(skill)) {
            if (persona.skills.discovery === 'opt-out') {
                continue; // Denied
            }
            skills.push(skill);
        }
        autoload.push(skill);
    }

    return {
        discoverable: skills,
        autoload,
    };
}
