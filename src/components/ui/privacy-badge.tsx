import {
    CircleHelp,
    Database,
    Eye,
    Flag,
    GraduationCap,
    type LucideIcon,
    ShieldCheck,
} from 'lucide-react';
import type { ModelPrivacy } from '@/config/schema';
import { cn } from '@/utils/cn';

interface PrivacyLevel {
    label: string;
    description: string;
    icon: LucideIcon;
    className: string;
}

/**
 * How privacy levels are presented. Only true zero data retention may be
 * called ZDR, so that nobody mistakes other levels for it.
 */
export const PRIVACY_LEVELS: Record<ModelPrivacy, PrivacyLevel> = {
    zdr: {
        label: 'ZDR',
        description:
            'Zero data retention. Model provider will not store your prompts.',
        icon: ShieldCheck,
        className: 'bg-green-50 text-green-700 ring-green-600/20',
    },
    flagged: {
        label: 'If flagged',
        description:
            'Provider may keep your prompts for human review if flagged by an automated system.',
        icon: Flag,
        className: 'bg-teal-50 text-teal-700 ring-teal-600/20',
    },
    'machine-check': {
        label: 'Stored',
        description:
            'The provider may routinely store prompts. No human will read them.',
        icon: Database,
        className: 'bg-amber-50 text-amber-700 ring-amber-600/20',
    },
    'human-check': {
        label: 'Human review',
        description:
            'The provider may routinely store prompts. Humans may monitor them for abuse.',
        icon: Eye,
        className: 'bg-orange-50 text-orange-700 ring-orange-600/20',
    },
    training: {
        label: 'Training',
        description:
            'The provider may use prompts for training or other purposes. Avoid personal data!',
        icon: GraduationCap,
        className: 'bg-red-50 text-red-700 ring-red-600/20',
    },
};

/**
 * Shown when privacy of a model has not been configured.
 */
const UNKNOWN_PRIVACY: PrivacyLevel = {
    label: 'Unknown',
    description: "Unknown: what may happen to prompts hasn't been configured.",
    icon: CircleHelp,
    className: 'bg-gray-50 text-gray-600 ring-gray-500/20',
};

interface PrivacyBadgeProps {
    /**
     * Privacy level, or undefined if unknown.
     */
    privacy: ModelPrivacy | undefined;

    /**
     * Show only the icon. Label is still available as tooltip.
     */
    compact?: boolean;

    className?: string;
}

/**
 * Shows what may happen to prompts sent to a model.
 */
export function PrivacyBadge({
    privacy,
    compact = false,
    className,
}: PrivacyBadgeProps) {
    const {
        label,
        description,
        icon: Icon,
        className: colors,
    } = privacy ? PRIVACY_LEVELS[privacy] : UNKNOWN_PRIVACY;
    return (
        <span
            role="img"
            aria-label={description}
            title={description}
            className={cn(
                'shrink-0 inline-flex items-center rounded-full ring-1 ring-inset',
                compact
                    ? 'w-5 h-5 justify-center'
                    : 'gap-1 px-1.5 py-0.5 text-xs font-medium whitespace-nowrap',
                colors,
                className,
            )}
        >
            <Icon className="w-3 h-3" />
            {!compact && label}
        </span>
    );
}
