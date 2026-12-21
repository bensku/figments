import { useSpace } from '@/context/space';
import { ConversationView } from './conversation';

interface SpaceProps {
    initialFocusedNode: string | null;
    onFocusChange: (nodeId: string | null) => void;
}

export const Space = ({ initialFocusedNode, onFocusChange }: SpaceProps) => {
    const { spaceDoc, denied } = useSpace();

    if (denied) {
        return (
            <div className="h-full flex items-center justify-center text-fg-muted">
                This space doesn't exist anymore.
            </div>
        );
    }
    if (!spaceDoc) {
        return (
            <div className="h-full flex items-center justify-center text-fg-muted">
                Loading...
            </div>
        );
    }

    return (
        <div className="flex flex-col h-full">
            <div className="flex-1 overflow-hidden">
                <ConversationView
                    initialFocusedNode={initialFocusedNode}
                    onFocusChange={onFocusChange}
                />
            </div>
        </div>
    );
};
