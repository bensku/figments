import type { ComponentProps, ReactNode } from 'react';
import { Link } from 'wouter';
import { cn } from '@/utils/cn';
import type { ControlSize } from './styles';

const SIZES: Record<ControlSize, string> = {
    sm: 'size-control-sm',
    md: 'size-control-md',
};

const VARIANTS = {
    ghost: 'text-fg-muted hover:bg-hover',
    // Main action of something, e.g. sending a message
    primary: 'bg-accent text-on-accent hover:bg-accent-hover',
    // Opaque, for buttons that float on top of content
    raised: 'bg-surface-raised border border-line shadow-raised text-fg-muted hover:bg-fill',
};

const TONES = {
    neutral: 'hover:text-fg',
    accent: 'hover:text-accent-fg',
    danger: 'hover:text-danger-fg',
    /** Keeps the color of the variant */
    none: '',
};

interface IconButtonProps
    extends Omit<ComponentProps<'button'>, 'aria-label' | 'title'> {
    /**
     * What the button does. Used as its accessible name and tooltip.
     */
    label: string;
    /**
     * Tooltip, if it should say more than the label does.
     */
    title?: string;
    size?: ControlSize;
    variant?: keyof typeof VARIANTS;
    /**
     * Color of the icon when the button is hovered. Primary buttons don't
     * have tones.
     */
    tone?: Exclude<keyof typeof TONES, 'none'>;
    /**
     * Makes the button a link to this address.
     */
    href?: string;
    /**
     * The icon; it should set its own size.
     */
    children: ReactNode;
}

/**
 * Square button with only an icon.
 *
 * @param className For placing the button in a layout.
 */
export function IconButton({
    label,
    title = label,
    size = 'md',
    variant = 'ghost',
    tone = 'neutral',
    href,
    className,
    type = 'button',
    children,
    ...props
}: IconButtonProps) {
    const classes = cn(
        'inline-flex items-center justify-center shrink-0 rounded-control transition-colors',
        'focus-visible:focus-ring disabled:opacity-50 disabled:pointer-events-none',
        SIZES[size],
        VARIANTS[variant],
        TONES[variant === 'primary' ? 'none' : tone],
        className,
    );
    if (href !== undefined) {
        return (
            <Link
                href={href}
                className={classes}
                aria-label={label}
                title={title}
            >
                {children}
            </Link>
        );
    }
    return (
        <button
            type={type}
            className={classes}
            aria-label={label}
            title={title}
            {...props}
        >
            {children}
        </button>
    );
}
