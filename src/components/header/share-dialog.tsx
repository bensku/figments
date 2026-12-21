import { any, type Row } from '@bensku/y-query';
import { useQuery } from '@bensku/y-query-react';
import { Check, Copy, Link, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type * as Y from 'yjs';
import type { CreateShareLinkRequest } from '@/api/project';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { IconButton } from '@/components/ui/icon-button';
import { Modal } from '@/components/ui/modal';
import { useProject } from '@/context/project';
import { createHocuspocusConnection } from '@/sync/hocuspocus';
import { ShareLinkTable } from '@/tables/members';
import { apiRequest } from '@/utils/api';

interface ShareDialogProps {
    isOpen: boolean;
    onClose: () => void;
    /**
     * Space to share, or undefined to share the whole project.
     */
    spaceId?: string;
}

export function ShareDialog({ isOpen, onClose, spaceId }: ShareDialogProps) {
    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={spaceId ? 'Share this space' : 'Share this project'}
            size="md"
        >
            <div className="p-6 overflow-y-auto h-full">
                <ShareDialogBody spaceId={spaceId} />
            </div>
        </Modal>
    );
}

/**
 * Opens members document of project, which lists its share links. Only
 * admins of the project can open it.
 */
function useMembersDoc(projectId: string) {
    const [doc, setDoc] = useState<Y.Doc | null>(null);
    const [denied, setDenied] = useState(false);
    useEffect(() => {
        setDoc(null);
        setDenied(false);
        const connection = createHocuspocusConnection({
            name: `${projectId}/members`,
            onSynced: setDoc,
            onAuthFailed: () => setDenied(true),
        });
        return () => connection.destroy();
    }, [projectId]);
    return { doc, denied };
}

function ShareDialogBody({ spaceId }: { spaceId?: string }) {
    const { projectId } = useProject();
    const { doc, denied } = useMembersDoc(projectId);
    if (denied) {
        return (
            <p className="text-sm text-fg-muted">
                Only the owner of this project can share it.
            </p>
        );
    }
    if (!doc) {
        return <p className="text-sm text-fg-subtle">Loading...</p>;
    }
    return <ShareDialogContent membersDoc={doc} spaceId={spaceId} />;
}

function ShareDialogContent({
    membersDoc,
    spaceId,
}: {
    membersDoc: Y.Doc;
    spaceId?: string;
}) {
    const { projectId } = useProject();
    const [error, setError] = useState<string | null>(null);
    const allLinks = useQuery(
        membersDoc,
        ShareLinkTable,
        () => any(),
        [],
        'content',
    );
    const links = allLinks
        .filter((link) => link.space === spaceId)
        .sort((a, b) => a.createdAt - b.createdAt);
    const what = spaceId ? 'space' : 'project';

    // Server changes links, since only it can write members document
    // Changes are shown once they reach the document
    const handleCreate = () => {
        setError(null);
        apiRequest('POST', `/api/projects/${projectId}/share-links`, {
            space: spaceId,
            allowWrites: false,
        } satisfies CreateShareLinkRequest).catch((e) =>
            setError(`Creating link failed: ${e.message}`),
        );
    };

    const handleRevoke = (token: string) => {
        setError(null);
        apiRequest(
            'DELETE',
            `/api/projects/${projectId}/share-links/${encodeURIComponent(token)}`,
        ).catch((e) => setError(`Revoking link failed: ${e.message}`));
    };

    return (
        <div className="space-y-6">
            <div>
                <p className="text-sm text-fg-muted mb-4">
                    {spaceId
                        ? 'Create a share link to let others view this space. Anyone with the link can view the conversation in read-only mode.'
                        : 'Create a share link to let others view this project. Anyone with the link can view all of its spaces, including ones created later, in read-only mode.'}
                </p>
                <Button variant="primary" onClick={handleCreate}>
                    <Link className="w-4 h-4" aria-hidden="true" />
                    Create share link
                </Button>
                {error && (
                    <p role="alert" className="mt-3 text-sm text-danger-fg">
                        {error}
                    </p>
                )}
            </div>

            {links.length > 0 ? (
                <div>
                    <h3 className="text-sm font-medium text-fg mb-3">
                        Active share links
                    </h3>
                    <div className="space-y-2">
                        {links.map((link) => (
                            <ShareLinkRow
                                key={link.key}
                                link={link}
                                url={shareUrl(projectId, link)}
                                onRevoke={handleRevoke}
                            />
                        ))}
                    </div>
                </div>
            ) : (
                <p className="text-sm text-fg-subtle italic">
                    No active share links. Create one to share this {what}.
                </p>
            )}
        </div>
    );
}

function shareUrl(projectId: string, link: Row<typeof ShareLinkTable>) {
    const path = link.space
        ? `/shared/space/${projectId}/${link.space}`
        : `/shared/project/${projectId}`;
    return `${window.location.origin}${path}?token=${encodeURIComponent(link.key)}`;
}

function ShareLinkRow({
    link,
    url,
    onRevoke,
}: {
    link: Row<typeof ShareLinkTable>;
    url: string;
    onRevoke: (token: string) => void;
}) {
    const [copied, setCopied] = useState(false);

    const handleCopy = async () => {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    return (
        <Card variant="sunken" className="flex items-center gap-1">
            <div className="flex-1 min-w-0 mr-1">
                <div className="text-xs font-mono text-fg-muted truncate">
                    {url}
                </div>
                <div className="mt-1 flex items-center gap-2">
                    <Badge>{link.allowWrites ? 'Can edit' : 'Read-only'}</Badge>
                </div>
            </div>
            <IconButton
                label={copied ? 'Copied!' : 'Copy link'}
                onClick={handleCopy}
            >
                {copied ? (
                    <Check
                        className="w-4 h-4 text-success-fg"
                        aria-hidden="true"
                    />
                ) : (
                    <Copy className="w-4 h-4" aria-hidden="true" />
                )}
            </IconButton>
            <IconButton
                label="Revoke link"
                tone="danger"
                onClick={() => onRevoke(link.key)}
            >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
            </IconButton>
        </Card>
    );
}
