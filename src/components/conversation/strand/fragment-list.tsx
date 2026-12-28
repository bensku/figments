import { eq } from '@bensku/y-query';
import { useQuery, useRow } from '@bensku/y-query-react';
import { useMemo } from 'react';
import { useSpaceDoc } from '@/context/space';
import { useUserSettings } from '@/hooks/useUserSettings';
import type { Citation } from '@/llm/citation';
import { FragmentTable, NodeTable } from '@/tables/node';
import { groupFragments } from './activity';
import { ActivityRun } from './activity-run';
import { FragmentRenderer, TextFragmentGroup } from './fragment';
import { SourceList } from './source-list';
import { citedSources } from './sources';

/**
 * Renders the full ordered fragment list for a node (text, thinking,
 * tool calls/results, files, etc). Shows a placeholder when there is
 * no content yet. Sources that the text cites are listed at the end once
 * the node is complete.
 *
 * When `skipFinalText` is set, trailing text fragments after the last
 * thinking/toolCall are hidden — matching the response extraction in
 * agentToTool so agent-call renderers can show progress without
 * duplicating the final response.
 */
export function NodeFragmentList({
    nodeId,
    skipFinalText = false,
}: {
    nodeId: string;
    skipFinalText?: boolean;
}) {
    const doc = useSpaceDoc();
    const node = useRow(doc, NodeTable, nodeId, 'content');
    const fragments = useQuery(
        doc,
        FragmentTable,
        () => eq('node', nodeId),
        [nodeId],
        'content',
    );

    const { toolActivity = 'summary' } = useUserSettings();

    const { fragmentGroups, textSkipped } = useMemo(() => {
        const sorted = [...fragments].sort((a, b) => a.offset - b.offset);
        const toDrop = new Set<number>();
        if (skipFinalText) {
            for (let i = sorted.length - 1; i >= 0; i--) {
                const type = sorted[i]?.data.type;
                if (type === 'thinking' || type === 'toolCall') {
                    break;
                }
                if (type === 'text') {
                    toDrop.add(i);
                }
            }
        }
        // End of the skipped text is not when what was before it ended
        const firstDropped = Math.min(...toDrop);
        return {
            fragmentGroups: groupFragments(
                sorted.filter(
                    ({ data }, i) =>
                        !toDrop.has(i) &&
                        !(data.type === 'turn_end' && i > firstDropped),
                ),
            ),
            textSkipped: toDrop.size > 0,
        };
    }, [fragments, skipFinalText]);

    const sources = useMemo(() => {
        const sources = new Map<string, Citation>();
        for (const { data } of fragments) {
            if (data.type === 'citation') {
                sources.set(data.id, data.citation);
            }
        }
        return sources;
    }, [fragments]);

    // Text does not cause updates here, but it no longer changes after this
    const showSources = node?.completed === true && !skipFinalText;
    const cited = useMemo(
        () => (showSources ? citedSources(fragments) : []),
        [fragments, showSources],
    );

    return (
        <>
            <div className="space-y-2 overflow-x-auto">
                {fragmentGroups.length > 0 ? (
                    fragmentGroups.map((group, i) => {
                        if (group.type === 'text') {
                            return (
                                <TextFragmentGroup
                                    key={group.fragments[0]?.key}
                                    fragments={group.fragments}
                                    sources={sources}
                                />
                            );
                        }
                        if (group.type === 'activity') {
                            return (
                                <ActivityRun
                                    key={group.activity.items[0]?.fragment.key}
                                    activity={group.activity}
                                    live={
                                        node?.completed === false &&
                                        !textSkipped &&
                                        i === fragmentGroups.length - 1
                                    }
                                    level={toolActivity}
                                />
                            );
                        }
                        return (
                            <FragmentRenderer
                                key={group.fragment.key}
                                fragment={group.fragment}
                            />
                        );
                    })
                ) : (
                    <span className="text-fg-subtle italic">
                        {node?.completed ? 'No content' : 'Waiting...'}
                    </span>
                )}
            </div>
            {cited.length > 0 && <SourceList sources={cited} />}
        </>
    );
}
