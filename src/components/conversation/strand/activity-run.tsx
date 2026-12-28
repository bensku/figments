import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { usePersonas } from '@/hooks/usePersonas';
import type { ToolActivity } from '@/tables/user';
import {
    type Activity,
    type ActivityItem,
    type ActivityStep,
    type AgentTitles,
    activitySteps,
    type CallItem,
    describeActivity,
    describeCurrent,
    describeStep,
    formatDuration,
    hasFailed,
} from './activity';
import { ThinkingFragment, ToolCallFragment } from './fragment';
import { CodeDetails } from './tools/sandbox';
import {
    ToolExpandButton,
    ToolExpandPanel,
    unwrapToolResult,
    useToolExpand,
} from './tools/shared';

function Item({ item }: { item: ActivityItem }) {
    if (item.type === 'call') {
        return (
            <ToolCallFragment
                fragment={item.fragment}
                result={item.result?.data.output}
            />
        );
    }
    const duration =
        item.endedAt !== undefined
            ? formatDuration(item.endedAt - item.fragment.createdAt)
            : undefined;
    return (
        <ThinkingFragment
            fragment={item.fragment}
            label={duration && `Thought for ${duration}`}
        />
    );
}

/**
 * Adds a button that shows the code that made some tool calls.
 */
function WithCode({
    codes,
    children,
}: {
    codes: CallItem[];
    children: ReactNode;
}) {
    const [showCode, setShowCode] = useState(false);
    if (codes.length === 0) {
        return children;
    }
    return (
        <div>
            <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">{children}</div>
                <button
                    type="button"
                    aria-expanded={showCode}
                    onClick={(e) => {
                        e.stopPropagation();
                        setShowCode(!showCode);
                    }}
                    className={`shrink-0 text-xs leading-5 rounded-inner hover:underline focus-visible:focus-ring ${codes.some(hasFailed) ? 'text-danger-fg' : 'text-fg-subtle hover:text-fg-muted'}`}
                >
                    {showCode ? 'Hide code' : 'View code'}
                </button>
            </div>
            {showCode && (
                <ToolExpandPanel>
                    {codes.map((code) => (
                        <CodeDetails
                            key={code.fragment.key}
                            input={code.fragment.data.input}
                            result={unwrapToolResult(code.result?.data.output)}
                        />
                    ))}
                </ToolExpandPanel>
            )}
        </div>
    );
}

function Calls({ calls }: { calls: CallItem[] }) {
    return calls.map((call) => <Item key={call.fragment.key} item={call} />);
}

function CallGroup({
    step,
    agents,
}: {
    step: Extract<ActivityStep, { type: 'calls' }>;
    agents: AgentTitles;
}) {
    const { expanded, toggle } = useToolExpand();
    const { title, detail, failed } = describeStep(step, agents);
    return (
        <div className="text-sm">
            <ToolExpandButton
                expanded={expanded}
                onToggle={toggle}
                muted={step.kind === 'code'}
            >
                <span className="shrink-0">{title}</span>
                {detail && (
                    <span className="ml-1 truncate">&middot; {detail}</span>
                )}
                {failed > 0 && (
                    <span className="ml-1 shrink-0 text-danger-fg">
                        &middot; {failed} failed
                    </span>
                )}
            </ToolExpandButton>
            {expanded && (
                <ToolExpandPanel>
                    <Calls calls={step.calls} />
                </ToolExpandPanel>
            )}
        </div>
    );
}

function Step({ step, agents }: { step: ActivityStep; agents: AgentTitles }) {
    if (step.type === 'thinking') {
        return <Item item={step} />;
    }
    const [call, ...others] = step.calls;
    return (
        <WithCode codes={step.codes}>
            {call && others.length === 0 ? (
                <Item item={call} />
            ) : (
                <CallGroup step={step} agents={agents} />
            )}
        </WithCode>
    );
}

interface ActivityRunProps {
    activity: Activity;
    /**
     * Whether the model is still doing this.
     */
    live: boolean;
    /**
     * How much is shown before the user opens anything.
     */
    level: ToolActivity;
}

/**
 * Shows thinking and tool calls between texts of a message as one line,
 * which can be opened to see the details.
 */
export function ActivityRun({ activity, live, level }: ActivityRunProps) {
    const personas = usePersonas();
    const agents = useCallback(
        (toolName: string) =>
            personas.find((p) => p.type === 'agent' && p.key === toolName)
                ?.title,
        [personas],
    );
    const { items } = activity;
    const steps = useMemo(() => activitySteps(items, agents), [items, agents]);

    // What the user chose, if they have opened or closed this
    const [choice, setChoice] = useState<boolean>();
    const expanded = choice ?? level !== 'summary';

    const [step, ...otherSteps] = steps;
    const [item, ...otherItems] = items;
    let content: ReactNode;
    // Whether the content is short enough to be shown without the line
    let single = false;
    if (level === 'everything') {
        single = otherItems.length === 0;
        content = items.map((item) => (
            <Item key={item.fragment.key} item={item} />
        ));
    } else if (
        step?.type === 'calls' &&
        step.calls.length > 1 &&
        otherSteps.length === 0
    ) {
        // The line already says what the group would
        content = (
            <WithCode codes={step.codes}>
                <div className="space-y-1">
                    <Calls calls={step.calls} />
                </div>
            </WithCode>
        );
    } else {
        single = otherSteps.length === 0;
        content = steps.map((step) => (
            <Step
                key={
                    step.type === 'thinking'
                        ? step.fragment.key
                        : step.calls[0]?.fragment.key
                }
                step={step}
                agents={agents}
            />
        ));
    }
    // By default, the line stays in place for as long as things are happening
    if (!item || (single && !(live && level === 'summary'))) {
        return content;
    }

    return (
        <div className="text-sm">
            <ToolExpandButton
                expanded={expanded}
                onToggle={() => setChoice(!expanded)}
            >
                {live ? (
                    <CurrentTitle activity={activity} agents={agents} />
                ) : (
                    <SummaryTitle activity={activity} agents={agents} />
                )}
            </ToolExpandButton>
            {expanded && <ToolExpandPanel>{content}</ToolExpandPanel>}
        </div>
    );
}

interface TitleProps {
    activity: Activity;
    agents: AgentTitles;
}

function SummaryTitle({ activity, agents }: TitleProps) {
    const { title, duration } = describeActivity(activity, agents);
    return (
        <>
            <span className="truncate" title={title}>
                {title}
            </span>
            {duration && (
                <span className="ml-1 shrink-0 text-fg-subtle">
                    &middot; {duration}
                </span>
            )}
        </>
    );
}

function CurrentTitle({ activity, agents }: TitleProps) {
    const { title, calls } = describeCurrent(activity, agents);
    return (
        <>
            <span className="truncate motion-safe:animate-pulse" title={title}>
                {title}
            </span>
            <span className="motion-safe:animate-pulse">…</span>
            {calls > 1 && (
                <span className="ml-1 shrink-0 text-fg-subtle">
                    &middot; {calls} calls
                </span>
            )}
        </>
    );
}
