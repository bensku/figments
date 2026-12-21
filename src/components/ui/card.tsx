import type { ComponentProps, ElementType } from 'react';
import { cn } from '@/utils/cn';

interface CardProps extends ComponentProps<'div'> {
    /**
     * Element to render the card as, when a div doesn't describe it well.
     */
    as?: ElementType;
    /**
     * Sunken cards are for secondary content inside other panels.
     */
    variant?: 'surface' | 'sunken';
    /**
     * Whether the card (or something that covers it) can be clicked.
     */
    interactive?: boolean;
}

/**
 * Bordered box for one item among others like it.
 *
 * @param className For layout of the card and its content.
 */
export function Card({
    as: Element = 'div',
    variant = 'surface',
    interactive = false,
    className,
    ...props
}: CardProps) {
    return (
        <Element
            className={cn(
                'rounded-container border border-line p-panel',
                variant === 'surface' ? 'bg-surface' : 'bg-surface-sunken',
                interactive &&
                    'transition hover:border-line-strong hover:shadow-raised',
                className,
            )}
            {...props}
        />
    );
}
