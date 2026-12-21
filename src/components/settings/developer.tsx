import { useRow } from '@bensku/y-query-react';
import { useState } from 'react';
import type * as Y from 'yjs';
import type { DigestReportResponse } from '@/api/project';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FieldDescription } from '@/components/ui/field';
import { useProject } from '@/context/project';
import { isDigestStale, SpaceTable } from '@/tables/project';
import { apiRequest } from '@/utils/api';
import { PaneContent, PaneHeader, SettingsSection } from './ui';

interface DeveloperSettingsProps {
    projectDoc: Y.Doc;
    spaceId: string;
}

/**
 * Tools for troubleshooting the open space. Only shown in development mode.
 */
export function DeveloperSettings({
    projectDoc,
    spaceId,
}: DeveloperSettingsProps) {
    return (
        <div className="flex flex-col h-full">
            <PaneHeader title="Developer" />
            <PaneContent>
                <DigestSection projectDoc={projectDoc} spaceId={spaceId} />
            </PaneContent>
        </div>
    );
}

function formatTime(time: number | undefined) {
    return time === undefined ? 'never' : new Date(time).toLocaleString();
}

function DigestSection({ projectDoc, spaceId }: DeveloperSettingsProps) {
    const { projectId } = useProject();
    const space = useRow(projectDoc, SpaceTable, spaceId, 'content');
    const [running, setRunning] = useState(false);
    const [report, setReport] = useState<DigestReportResponse | null>(null);

    if (!space) {
        return (
            <SettingsSection title="Space summary">
                <FieldDescription tone="muted">
                    This space is not listed in its project, so it has no
                    summary.
                </FieldDescription>
            </SettingsSection>
        );
    }

    const digest = space.digest;
    const summarize = () => {
        setRunning(true);
        setReport(null);
        const start = Date.now();
        apiRequest<DigestReportResponse>(
            'POST',
            `/api/projects/${projectId}/spaces/${spaceId}/digest`,
            { force: true },
        )
            .catch(
                (e: Error): DigestReportResponse => ({
                    status: 'failed',
                    error: e.message,
                    duration: Date.now() - start,
                }),
            )
            .then(setReport)
            .finally(() => setRunning(false));
    };

    return (
        <SettingsSection title="Space summary">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                <dt className="text-fg-muted">Title</dt>
                <dd>
                    {space.title || (
                        <span className="text-fg-subtle italic">none</span>
                    )}
                    <span className="ml-2 text-fg-muted">
                        (
                        {space.titleGenerated === undefined
                            ? 'source unknown'
                            : space.titleGenerated
                              ? 'generated'
                              : 'written by user'}
                        )
                    </span>
                </dd>
                <dt className="text-fg-muted">Last active</dt>
                <dd>{formatTime(space.lastActiveAt)}</dd>
                <dt className="text-fg-muted">Summarized</dt>
                <dd>
                    {formatTime(digest?.updatedAt)}
                    {isDigestStale(space) && (
                        <span className="ml-2 text-warning-fg">(stale)</span>
                    )}
                </dd>
                <dt className="text-fg-muted">Gist</dt>
                <dd className="text-fg">
                    {digest?.gist ?? (
                        <span className="text-fg-subtle italic">none</span>
                    )}
                </dd>
                <dt className="text-fg-muted">Threads</dt>
                <dd>
                    {digest && digest.threads.length > 0 ? (
                        <ol className="list-decimal pl-5 space-y-1">
                            {digest.threads.map((thread) => (
                                <li key={thread.node}>
                                    <span className="font-medium text-fg">
                                        {thread.title || 'Untitled'}
                                    </span>
                                    {thread.summary && (
                                        <span className="text-fg-muted">
                                            {' '}
                                            — {thread.summary}
                                        </span>
                                    )}
                                    <code className="ml-1 text-xs text-fg-subtle">
                                        {thread.node}
                                    </code>
                                </li>
                            ))}
                        </ol>
                    ) : (
                        <span className="text-fg-subtle italic">none</span>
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

function ReportView({ report }: { report: DigestReportResponse }) {
    const seconds = (report.duration / 1000).toFixed(1);
    return (
        <Card variant="sunken" className="text-sm space-y-1">
            <p
                className={
                    report.status === 'failed'
                        ? 'text-danger-fg font-medium'
                        : 'text-fg font-medium'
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
                <pre className="whitespace-pre-wrap text-xs text-danger-fg">
                    {report.error}
                </pre>
            )}
            {report.title && (
                <p className="text-fg">Retitled: {report.title}</p>
            )}
            {report.note && <p className="text-warning-fg">{report.note}</p>}
            {(report.features !== undefined || report.usage) && (
                <p className="text-fg-muted">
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
                    <summary className="cursor-pointer text-fg-muted">
                        Model input ({report.input.length.toLocaleString()}{' '}
                        characters)
                    </summary>
                    <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap text-xs text-fg bg-surface border border-line rounded-inner p-2">
                        {report.input}
                    </pre>
                </details>
            )}
        </Card>
    );
}
