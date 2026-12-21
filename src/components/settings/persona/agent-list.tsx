import { CheckboxField, FieldDescription } from '@/components/ui/field';
import type { Persona } from '@/tables/persona';
import { SPACING } from '../styles';

interface AgentListProps {
    availableAgents: Persona[];
    selectedAgents: string[];
    onToggle: (agentKey: string) => void;
    isReadOnly: boolean;
}

export function AgentList({
    availableAgents,
    selectedAgents,
    onToggle,
    isReadOnly,
}: AgentListProps) {
    if (availableAgents.length === 0) {
        return (
            <FieldDescription tone="muted">
                No agents available. Create agents in the Agents tab.
            </FieldDescription>
        );
    }

    return (
        <div className={SPACING.SECTION_GAP_SM}>
            {availableAgents.map((agent) => (
                <CheckboxField
                    key={agent.key}
                    id={`agent-${agent.key}`}
                    label={agent.title}
                    checked={selectedAgents.includes(agent.key)}
                    onChange={() => onToggle(agent.key)}
                    disabled={isReadOnly}
                />
            ))}
        </div>
    );
}
