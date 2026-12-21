import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { CONTROL_SIZE, type ControlSize } from './styles';

export type ButtonVariant =
    | 'primary'
    | 'secondary'
    | 'ghost'
    | 'danger'
    | 'danger-ghost';

const VARIANTS: Record<ButtonVariant, string> = {
    primary: 'bg-accent text-on-accent hover:bg-accent-hover',
    // Toggle buttons (with aria-pressed) show their state with accent color
    secondary:
        'border border-line-strong text-fg hover:bg-hover aria-pressed:border-accent-fg/40 aria-pressed:bg-accent-subtle aria-pressed:text-accent-fg',
    ghost: 'text-fg-muted hover:bg-hover hover:text-fg',
    danger: 'bg-danger text-on-danger hover:bg-danger-hover',
    'danger-ghost': 'text-danger-fg hover:bg-danger-subtle',
};

interface ButtonProps extends ComponentProps<'button'> {
    variant?: ButtonVariant;
    size?: ControlSize;
}

/**
 * Button with a text label, and optionally an icon as its child.
 *
 * @param className For placing the button in a layout; use variants to
 * change how it looks.
 */
export function Button({
    variant = 'secondary',
    size = 'md',
    className,
    type = 'button',
    ...props
}: ButtonProps) {
    return (
        <button
            type={type}
            className={cn(
                'inline-flex items-center justify-center gap-1.5 shrink-0 font-medium whitespace-nowrap rounded-control transition-colors',
                'focus-visible:focus-ring disabled:opacity-50 disabled:pointer-events-none',
                CONTROL_SIZE[size],
                VARIANTS[variant],
                className,
            )}
            {...props}
        />
    );
}

/**
 * Small button that looks like text, for secondary actions next to other
 * content.
 */
export function TextButton({
    onClick,
    children,
    tone = 'muted',
    title,
}: {
    onClick: () => void;
    children: ReactNode;
    tone?: 'muted' | 'link';
    title?: string;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            title={title}
            className={cn(
                'text-xs shrink-0 rounded-inner transition-colors focus-visible:focus-ring',
                tone === 'muted'
                    ? 'text-fg-muted hover:text-fg'
                    : 'font-medium text-link hover:underline',
            )}
        >
            {children}
        </button>
    );
}
