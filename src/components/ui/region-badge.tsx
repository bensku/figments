import type { ModelRegion } from '@/config/schema';
import { cn } from '@/utils/cn';

const REGIONS: Record<
    ModelRegion,
    { label: string; description: string; className: string }
> = {
    eu: {
        label: 'EU',
        description: 'Prompts are processed within European Union',
        className: 'bg-blue-50 text-blue-700 ring-blue-600/20',
    },
    us: {
        label: 'US',
        description: 'Prompts are processed within United States',
        className: 'bg-slate-50 text-slate-700 ring-slate-600/20',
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
    const { label, description, className: colors } = REGIONS[region];
    return (
        <span
            role="img"
            aria-label={description}
            title={description}
            className={cn(
                'shrink-0 inline-flex items-center justify-center h-5 px-1.5 rounded-full ring-1 ring-inset',
                'text-[0.625rem] font-semibold',
                colors,
                className,
            )}
        >
            {label}
        </span>
    );
}
