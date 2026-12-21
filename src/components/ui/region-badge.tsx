import type { ModelRegion } from '@/config/schema';
import { Badge } from './badge';

const REGIONS: Record<ModelRegion, { label: string; description: string }> = {
    eu: {
        label: 'EU',
        description: 'Prompts are processed within European Union',
    },
    us: {
        label: 'US',
        description: 'Prompts are processed within United States',
    },
};

interface RegionBadgeProps {
    /**
     * Region, or undefined if prompts may be processed anywhere.
     */
    region: ModelRegion | undefined;

    className?: string;
}

/**
 * Shows where prompts sent to a model are processed. Shows nothing if region
 * is not known.
 */
export function RegionBadge({ region, className }: RegionBadgeProps) {
    if (!region) {
        return null;
    }
    const { label, description } = REGIONS[region];
    return (
        <Badge
            role="img"
            aria-label={description}
            title={description}
            size="sm"
            className={className}
        >
            {label}
        </Badge>
    );
}
