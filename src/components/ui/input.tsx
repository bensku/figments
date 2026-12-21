import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { CONTROL_SIZE, type ControlSize } from './styles';

/**
 * Classes of things that look like text fields, without their size.
 */
export const FIELD_BASE =
    'rounded-control border border-line-strong bg-surface text-fg placeholder:text-fg-subtle focus-visible:focus-ring-field disabled:bg-fill disabled:text-fg-muted disabled:cursor-not-allowed';

/**
 * Classes of single-line things that look like text fields, for controls
 * that are not inputs; prefer {@link TextInput} when possible.
 */
export function fieldClass(size: ControlSize = 'md') {
    return cn(FIELD_BASE, CONTROL_SIZE[size]);
}

interface TextInputProps extends Omit<ComponentProps<'input'>, 'size'> {
    size?: ControlSize;
    /**
     * Icon shown inside the input, before its text.
     */
    icon?: ReactNode;
}

/**
 * Single-line input for text, numbers and such.
 *
 * @param className For placing the input in a layout, e.g. its width.
 */
export function TextInput({
    size = 'md',
    icon,
    className,
    type = 'text',
    ...props
}: TextInputProps) {
    if (icon) {
        return (
            <span className={cn('relative block', className)}>
                <span
                    className={cn(
                        'absolute top-1/2 -translate-y-1/2 text-fg-subtle pointer-events-none',
                        size === 'sm' ? 'left-2 size-3.5' : 'left-2.5 size-4',
                    )}
                    aria-hidden="true"
                >
                    {icon}
                </span>
                <input
                    type={type}
                    className={cn(
                        'block w-full',
                        fieldClass(size),
                        size === 'sm' ? 'pl-7' : 'pl-8',
                    )}
                    {...props}
                />
            </span>
        );
    }
    return (
        <input
            type={type}
            className={cn('block', fieldClass(size), className)}
            {...props}
        />
    );
}

interface TextareaProps extends ComponentProps<'textarea'> {
    size?: ControlSize;
}

/**
 * Multi-line text input. One row of it is as high as other controls.
 *
 * @param className For placing the textarea in a layout, and for how it
 * resizes.
 */
export function Textarea({ size = 'md', className, ...props }: TextareaProps) {
    return (
        <textarea
            className={cn(
                'block',
                FIELD_BASE,
                size === 'sm'
                    ? 'px-[calc(var(--spacing-control-x)*2/3)] py-[calc((var(--spacing-control-sm)-1rem)/2)] text-xs'
                    : 'px-control-x py-[calc((var(--spacing-control-md)-1.25rem)/2)] text-sm',
                className,
            )}
            {...props}
        />
    );
}

const CHECK_CLASS =
    'size-3.5 shrink-0 accent-accent focus-visible:focus-ring disabled:cursor-not-allowed';

export function Checkbox({
    className,
    ...props
}: Omit<ComponentProps<'input'>, 'type'>) {
    return (
        <input
            type="checkbox"
            className={cn(CHECK_CLASS, className)}
            {...props}
        />
    );
}

export function Radio({
    className,
    ...props
}: Omit<ComponentProps<'input'>, 'type'>) {
    return (
        <input type="radio" className={cn(CHECK_CLASS, className)} {...props} />
    );
}
