import { requireUser } from '@/auth/hook';
import { CONFIG } from '@/config';
import type { SandboxInfo } from '@/context/instance';
import { modelFeatures } from '@/llm/feature';
import { MODELS } from '@/llm/model';
import { modelRegion } from '@/llm/region';
import { INSTANCE_SKILLS } from '@/llm/skill';
import type { SkillMetadata } from '@/llm/skill/types';
import { toolMetadata } from '@/llm/tool';
import { modelVendor } from '@/llm/vendor';
import { router } from './router';

export const instanceRoutes = router({
    '/api/instance/info': async (req) => {
        await requireUser(req);
        return Response.json({
            // Development tools are shown in UI
            dev: process.env.NODE_ENV !== 'production',
        });
    },

    // Allow user to get list of admin-specified personas (for display purposes)
    '/api/instance/personas': async (req) => {
        await requireUser(req);
        // TODO allow instance admin to disable exposing system prompt, exact tool configurations, etc?
        return Response.json(CONFIG.personas);
    },

    '/api/instance/models': async (req) => {
        await requireUser(req);
        return Response.json(
            MODELS.map(({ config }) => ({
                id: config.id,
                displayName: config.displayName,
                vendor: modelVendor(config),
                privacy: config.privacy,
                region: modelRegion(config),
                features: modelFeatures(config),
            })),
        );
    },

    '/api/instance/tools': async (req) => {
        await requireUser(req);
        return Response.json(toolMetadata());
    },

    '/api/instance/skills': async (req) => {
        await requireUser(req);
        return Response.json(
            INSTANCE_SKILLS.map(
                ({ name, description, allowedTools }): SkillMetadata => ({
                    name,
                    description,
                    allowedTools,
                }),
            ),
        );
    },

    '/api/instance/sandboxes': async (req) => {
        await requireUser(req);
        // Options are not exposed, since they may contain e.g. host paths
        return Response.json(
            CONFIG.sandboxes.map(
                ({ id, displayName, description }): SandboxInfo => ({
                    id,
                    displayName,
                    description,
                }),
            ),
        );
    },
});
