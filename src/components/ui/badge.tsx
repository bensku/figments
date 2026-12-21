import type { ComponentProps } from 'react';
import { cn } from '@/utils/cn';
import { type PaletteColor, tint } from '@/utils/colors';

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

const TONES: Record<BadgeTone, string> = {
    neutral: 'bg-fill text-fg-muted',
    accent: 'bg-accent-subtle text-accent-fg',
    success: 'bg-success-subtle text-success-fg',
    warning: 'bg-warning-subtle text-warning-fg',
    danger: 'bg-danger-subtle text-danger-fg',
};

const SIZES = {
    sm: 'h-4 px-1.5 text-2xs',
    md: 'h-5 px-2 text-xs',
    /** Only an icon, without a label */
    icon: 'size-5 justify-center',
};

interface BadgeProps extends Omit<ComponentProps<'span'>, 'color'> {
    /**
     * What the badge says about the thing, e.g. that something is wrong
     * with it.
     */
    tone?: BadgeTone;
    /**
     * Color of the theme's palette, for badges that only tell things apart.
     * Replaces color of the tone.
     */
    color?: PaletteColor;
    size?: keyof typeof SIZES;
}

/**
 * Short label that tells something about the thing it is next to.
 *
 * @param className For placing the badge in a layout.
 */
export function Badge({
    tone = 'neutral',
    color,
    size = 'md',
    className,
    style,
    ...props
}: BadgeProps) {
    return (
        <span
            className={cn(
                'shrink-0 inline-flex items-center gap-1 rounded-badge font-medium whitespace-nowrap',
                SIZES[size],
                color ? 'bg-tint-soft text-tint-fg' : TONES[tone],
                className,
            )}
            style={color ? { ...tint(color), ...style } : style}
            {...props}
        />
    );
}
