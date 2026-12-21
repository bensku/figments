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
import { Badge, type BadgeTone } from './badge';

interface PrivacyLevel {
    label: string;
    description: string;
    icon: LucideIcon;
    tone: BadgeTone;
}

/**
 * How privacy levels are presented. Only true zero data retention may be
 * called ZDR, so that nobody mistakes other levels for it. Levels that share
 * a color are told apart by their icons and labels.
 */
export const PRIVACY_LEVELS: Record<ModelPrivacy, PrivacyLevel> = {
    zdr: {
        label: 'ZDR',
        description:
            'Zero data retention. Model provider will not store your prompts.',
        icon: ShieldCheck,
        tone: 'success',
    },
    flagged: {
        label: 'If flagged',
        description:
            'Provider may keep your prompts for human review if flagged by an automated system.',
        icon: Flag,
        tone: 'success',
    },
    'machine-check': {
        label: 'Stored',
        description:
            'The provider may routinely store prompts. No human will read them.',
        icon: Database,
        tone: 'warning',
    },
    'human-check': {
        label: 'Human review',
        description:
            'The provider may routinely store prompts. Humans may monitor them for abuse.',
        icon: Eye,
        tone: 'warning',
    },
    training: {
        label: 'Training',
        description:
            'The provider may use prompts for training or other purposes.',
        icon: GraduationCap,
        tone: 'danger',
    },
};

/**
 * Shown when privacy of a model has not been configured.
 */
const UNKNOWN_PRIVACY: PrivacyLevel = {
    label: 'Unknown',
    description: "Unknown: what may happen to prompts hasn't been configured.",
    icon: CircleHelp,
    tone: 'neutral',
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
        tone,
    } = privacy ? PRIVACY_LEVELS[privacy] : UNKNOWN_PRIVACY;
    return (
        <Badge
            role="img"
            aria-label={description}
            title={description}
            tone={tone}
            size={compact ? 'icon' : 'md'}
            className={className}
        >
            <Icon className="w-3 h-3" />
            {!compact && label}
        </Badge>
    );
}
