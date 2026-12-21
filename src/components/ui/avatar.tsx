import { cn } from '@/utils/cn';

/**
 * Stands for a person, with initials of their name.
 */
export function Avatar({
    name,
    className,
}: {
    name: string;
    className?: string;
}) {
    return (
        <span
            className={cn(
                'size-8 shrink-0 rounded-full bg-fill text-fg-muted flex items-center justify-center text-sm font-medium',
                className,
            )}
            aria-hidden="true"
        >
            {name.slice(0, 2).toUpperCase()}
        </span>
    );
}
