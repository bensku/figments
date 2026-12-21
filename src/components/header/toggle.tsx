import { Button } from '@/components/ui/button';
import { useView } from '@/context/view';

export function ViewToggle() {
    const { viewMode, toggleViewMode } = useView();

    return (
        <Button onClick={toggleViewMode}>
            {viewMode === 'strand' ? 'Show Tree' : 'Show Conversation'}
        </Button>
    );
}
