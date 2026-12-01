/**
 * Skill types that are shared by server and frontend.
 */

export interface SkillMetadata {
    name: string;
    description: string;
    /**
     * Names of tools that the skill uses.
     */
    allowedTools: string[];
}
