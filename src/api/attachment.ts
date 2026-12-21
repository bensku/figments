import { checkAccess } from '@/auth/acl';
import { loadProjectAcls, requireUser } from '@/auth/hook';
import { validateSpaceId } from '@/auth/project';
import { validateId } from '@/auth/user';
import { loadAttachment, saveAttachment } from '@/llm/attachment';
import { isInlineMediaType, normalizeMediaType } from '@/utils/media-type';
import { api } from './http';
import { router } from './router';

export const attachmentRoutes = router({
    // Serve uploaded attachments
    '/api/attachment/:projectId/:spaceId/:id': api(async (req) => {
        const projectId = validateId(req.params.projectId, 'project id');
        const spaceId = validateSpaceId(req.params.spaceId);
        const attachmentId = validateId(req.params.id, 'attachment id');
        const session = await requireUser(req);
        await loadProjectAcls(session, projectId);
        checkAccess(session, [
            {
                type: 'read-upload',
                resource: `${projectId}/${spaceId}/${attachmentId}`,
            },
        ]);

        const url = new URL(req.url);

        // y-query data describes what type this is
        const mimeType = normalizeMediaType(url.searchParams.get('type'));
        const content = await loadAttachment(
            projectId,
            spaceId,
            attachmentId,
            mimeType,
        );
        if (content === null) {
            return new Response('not found', { status: 404 });
        }

        if (isInlineMediaType(mimeType)) {
            return new Response(content, {
                headers: {
                    'Content-Type': mimeType,
                    'X-Content-Type-Options': 'nosniff',
                },
            });
        }
        // Anything else could be e.g. HTML that runs scripts as us, so it
        // can only be downloaded. This is very important if sharing is ever
        // implemented, but also prevents users from XSSing themself.
        return new Response(content, {
            headers: {
                'Content-Type': 'application/octet-stream',
                'Content-Disposition': 'attachment',
                'X-Content-Type-Options': 'nosniff',
            },
        });
    }),

    // Allow attachment uploads!
    '/api/attachment/:projectId/:spaceId/upload': {
        POST: api(async (req) => {
            const projectId = validateId(req.params.projectId, 'project id');
            const spaceId = validateSpaceId(req.params.spaceId);
            const session = await requireUser(req);
            await loadProjectAcls(session, projectId);
            checkAccess(session, [
                {
                    type: 'write-upload',
                    resource: `${projectId}/${spaceId}`,
                },
            ]);

            const formData = await req.formData();
            const file = formData.get('file');
            if (!file || typeof file === 'string') {
                return Response.json(
                    { error: 'missing file' },
                    { status: 400 },
                );
            }
            // Bun ignores Content-Type of the file part and guesses File.type
            // from file name instead, so client sends the type separately.
            // Any type is fine; what browsers may display is decided when serving
            const type = formData.get('type');
            const mimeType = normalizeMediaType(
                typeof type === 'string' && type ? type : file.type,
            );

            const id = await saveAttachment(projectId, spaceId, mimeType, file);
            // Attachment can only be loaded with the type it was saved as
            return Response.json({ id, mediaType: mimeType });
        }),
    },
});
