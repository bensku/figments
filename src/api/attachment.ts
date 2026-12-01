import { checkAccess } from '@/auth/acl';
import { requireUser } from '@/auth/hook';
import { validateId } from '@/auth/user';
import { loadAttachment, saveAttachment } from '@/llm/attachment';
import { isInlineMediaType, normalizeMediaType } from '@/utils/media-type';
import { router } from './router';

export const attachmentRoutes = router({
    // Serve uploaded attachments
    '/api/attachment/:spaceId/:id': async (req) => {
        const session = await requireUser(req);
        const spaceId = validateId(req.params.spaceId, 'space id');
        const attachmentId = validateId(req.params.id, 'attachment id');
        checkAccess(session, [
            {
                type: 'read-upload',
                resource: `${session.user.id}/${spaceId}/${attachmentId}`,
            },
        ]);

        const url = new URL(req.url);

        // y-query data describes what type this is
        const mimeType = normalizeMediaType(url.searchParams.get('type'));
        const content = await loadAttachment(
            session.user.id,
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
    },

    // Allow attachment uploads!
    '/api/attachment/:spaceId/upload': async (req) => {
        const session = await requireUser(req);
        const spaceId = validateId(req.params.spaceId, 'space id');
        checkAccess(session, [
            {
                type: 'write-upload',
                resource: `${session.user.id}/${spaceId}`,
            },
        ]);

        const formData = await req.formData();
        const file = formData.get('file');
        if (!file || typeof file === 'string') {
            return Response.json({ error: 'missing file' }, { status: 400 });
        }
        // Any type is fine; what browsers may display is decided when serving
        const mimeType = normalizeMediaType(file.type);

        const id = await saveAttachment(
            session.user.id,
            spaceId,
            mimeType,
            file,
        );
        return Response.json({ id });
    },
});
