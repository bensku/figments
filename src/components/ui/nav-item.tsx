import type { ReactNode } from 'react';
import { Link } from 'wouter';
import { cn } from '@/utils/cn';

interface NavItemProps {
    /**
     * Where the item takes the user. Leave out for items that do something
     * else when clicked.
     */
    href?: string;
    onClick?: () => void;
    /**
     * Whether this is the place where the user is now.
     */
    active?: boolean;
    /**
     * Shows the item as if it was hovered, e.g. while its menu is open.
     */
    highlighted?: boolean;
    disabled?: boolean;
    icon?: ReactNode;
    title?: string;
    /**
     * For placing the item in a layout, e.g. to leave room for a button
     * that is drawn on top of it.
     */
    className?: string;
    children: ReactNode;
}

/**
 * Row in a navigation list, such as the sidebar.
 */
export function NavItem({
    href,
    onClick,
    active = false,
    highlighted = false,
    disabled,
    icon,
    title,
    className,
    children,
}: NavItemProps) {
    const classes = cn(
        'w-full flex items-center gap-2 px-control-x py-row-y rounded-control text-sm text-left transition-colors',
        'focus-visible:focus-ring disabled:opacity-50 disabled:pointer-events-none',
        active
            ? 'bg-selected text-accent-fg font-medium'
            : 'text-fg hover:bg-hover',
        highlighted && !active && 'bg-hover',
        className,
    );
    const content = (
        <>
            {icon && (
                <span className="size-4 shrink-0" aria-hidden="true">
                    {icon}
                </span>
            )}
            <span className="flex-1 min-w-0 truncate">{children}</span>
        </>
    );
    if (href !== undefined) {
        return (
            <Link
                href={href}
                onClick={onClick}
                title={title}
                aria-current={active ? 'page' : undefined}
                className={classes}
            >
                {content}
            </Link>
        );
    }
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            title={title}
            aria-current={active ? 'page' : undefined}
            className={classes}
        >
            {content}
        </button>
    );
}
