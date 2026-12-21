import type { ComponentProps } from 'react';
import { cn } from '@/utils/cn';

const TONES = {
    neutral: 'border-line bg-surface-sunken text-fg-muted',
    success: 'border-success-fg/25 bg-success-subtle text-success-fg',
    warning: 'border-warning-fg/25 bg-warning-subtle text-warning-fg',
    danger: 'border-danger-fg/25 bg-danger-subtle text-danger-fg',
};

interface CalloutProps extends ComponentProps<'div'> {
    tone?: keyof typeof TONES;
}

/**
 * Box with a message that should stand out from content around it, such
 * as an error.
 *
 * @param className For placing the callout in a layout, and its text size.
 */
export function Callout({
    tone = 'neutral',
    className,
    ...props
}: CalloutProps) {
    return (
        <div
            className={cn(
                'rounded-control border px-control-x py-2',
                TONES[tone],
                className,
            )}
            {...props}
        />
    );
}
