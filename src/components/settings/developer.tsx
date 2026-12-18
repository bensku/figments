import { useRow } from '@bensku/y-query-react';
import type { HocuspocusProvider } from '@hocuspocus/provider';
import { useEffect, useState } from 'react';
import type * as Y from 'yjs';
import type z from 'zod';
import { sendMessage } from '@/sync/hocuspocus';
import { ServerMessage } from '@/sync/messages';
import { isDigestStale, SpaceTable } from '@/tables/user';
import {
    Button,
    FieldDescription,
    PaneContent,
    PaneHeader,
    SettingsSection,
} from './ui';

type DigestReport = Extract<
    z.infer<typeof ServerMessage>,
    { type: 'digestReport' }
>;

interface DeveloperSettingsProps {
    userDoc: Y.Doc;
    userProvider: HocuspocusProvider;
    spaceId: string;
}

/**
 * Tools for troubleshooting the open space. Only shown in development mode.
 */
export function DeveloperSettings({
    userDoc,
    userProvider,
    spaceId,
}: DeveloperSettingsProps) {
    return (
        <div className="flex flex-col h-full">
            <PaneHeader title="Developer" />
            <PaneContent>
                <DigestSection
                    userDoc={userDoc}
                    userProvider={userProvider}
                    spaceId={spaceId}
                />
            </PaneContent>
        </div>
    );
}

function formatTime(time: number | undefined) {
    return time === undefined ? 'never' : new Date(time).toLocaleString();
}

function DigestSection({
    userDoc,
    userProvider,
    spaceId,
}: DeveloperSettingsProps) {
    const space = useRow(userDoc, SpaceTable, spaceId, 'content');
    const [running, setRunning] = useState(false);
    const [report, setReport] = useState<DigestReport | null>(null);

    useEffect(() => {
        const handleStateless = ({ payload }: { payload: string }) => {
            const message = ServerMessage.safeParse(JSON.parse(payload));
            if (
                message.success &&
                message.data.type === 'digestReport' &&
                message.data.space === spaceId
            ) {
                setReport(message.data);
                setRunning(false);
            }
        };
        userProvider.on('stateless', handleStateless);
        return () => {
            userProvider.off('stateless', handleStateless);
        };
    }, [userProvider, spaceId]);

    if (!space) {
        return (
            <SettingsSection title="Space summary">
                <FieldDescription tone="muted">
                    This space is not one of yours, so it has no summary.
                </FieldDescription>
            </SettingsSection>
        );
    }

    const digest = space.digest;
    const summarize = () => {
        setRunning(true);
        setReport(null);
        sendMessage(userProvider, {
            type: 'refreshDigest',
            space: spaceId,
            force: true,
        });
    };

    return (
        <SettingsSection title="Space summary">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                <dt className="text-gray-500">Title</dt>
                <dd>
                    {space.title || (
                        <span className="text-gray-400 italic">none</span>
                    )}
                    <span className="ml-2 text-gray-500">
                        (
                        {space.titleGenerated === undefined
                            ? 'source unknown'
                            : space.titleGenerated
                              ? 'generated'
                              : 'written by user'}
                        )
                    </span>
                </dd>
                <dt className="text-gray-500">Last active</dt>
                <dd>{formatTime(space.lastActiveAt)}</dd>
                <dt className="text-gray-500">Summarized</dt>
                <dd>
                    {formatTime(digest?.updatedAt)}
                    {isDigestStale(space) && (
                        <span className="ml-2 text-amber-700">(stale)</span>
                    )}
                </dd>
                <dt className="text-gray-500">Gist</dt>
                <dd className="text-gray-800">
                    {digest?.gist ?? (
                        <span className="text-gray-400 italic">none</span>
                    )}
                </dd>
                <dt className="text-gray-500">Threads</dt>
                <dd>
                    {digest && digest.threads.length > 0 ? (
                        <ol className="list-decimal pl-5 space-y-1">
                            {digest.threads.map((thread) => (
                                <li key={thread.node}>
                                    <span className="font-medium text-gray-800">
                                        {thread.title || 'Untitled'}
                                    </span>
                                    {thread.summary && (
                                        <span className="text-gray-600">
                                            {' '}
                                            — {thread.summary}
                                        </span>
                                    )}
                                    <code className="ml-1 text-xs text-gray-400">
                                        {thread.node}
                                    </code>
                                </li>
                            ))}
                        </ol>
                    ) : (
                        <span className="text-gray-400 italic">none</span>
                    )}
                </dd>
            </dl>

            <div className="flex items-center gap-3">
                <Button
                    variant="primary"
                    onClick={summarize}
                    disabled={running}
                >
                    {running ? 'Summarizing…' : 'Summarize now'}
                </Button>
                <FieldDescription tone="muted">
                    Runs the summarizer immediately, even if summary is up to
                    date.
                </FieldDescription>
            </div>

            {report && <ReportView report={report} />}
        </SettingsSection>
    );
}

function ReportView({ report }: { report: DigestReport }) {
    const seconds = (report.duration / 1000).toFixed(1);
    return (
        <div className="rounded-md border border-gray-200 bg-gray-50 p-3 text-sm space-y-1">
            <p
                className={
                    report.status === 'failed'
                        ? 'text-red-700 font-medium'
                        : 'text-gray-800 font-medium'
                }
            >
                {
                    {
                        updated: `Updated in ${seconds} s`,
                        queued: 'Already running; will run again after it',
                        missing: 'Space no longer exists',
                        failed: `Failed after ${seconds} s`,
                    }[report.status]
                }
            </p>
            {report.error && (
                <pre className="whitespace-pre-wrap text-xs text-red-700">
                    {report.error}
                </pre>
            )}
            {report.title && (
                <p className="text-gray-700">Retitled: {report.title}</p>
            )}
            {report.note && <p className="text-amber-700">{report.note}</p>}
            {(report.features !== undefined || report.usage) && (
                <p className="text-gray-600">
                    Features: {report.features || 'provider defaults'}
                    {report.usage && (
                        <>
                            {' · '}
                            Tokens: {report.usage.input ?? '?'} in,{' '}
                            {report.usage.output ?? '?'} out
                            {report.usage.reasoning !== undefined &&
                                ` (${report.usage.reasoning} reasoning)`}
                        </>
                    )}
                </p>
            )}
            {report.input !== undefined && (
                <details>
                    <summary className="cursor-pointer text-gray-600">
                        Model input ({report.input.length.toLocaleString()}{' '}
                        characters)
                    </summary>
                    <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap text-xs text-gray-700 bg-white border border-gray-200 rounded p-2">
                        {report.input}
                    </pre>
                </details>
            )}
        </div>
    );
}
