import {
    createContext,
    type ReactNode,
    useContext,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
} from 'react';
import { cn } from '@/utils/cn';
import { FLOATING_PANEL, MENU_ITEM } from './styles';

interface DropdownProps {
    trigger: ReactNode;
    children: ReactNode;
    align?: 'left' | 'right';
    /**
     * Which side of the trigger the menu opens on. Auto picks the side
     * with more room in the viewport.
     */
    position?: 'bottom' | 'top' | 'auto';
    triggerOnContextMenu?: boolean;
    /**
     * Whether the menu is open, for opening it from elsewhere too (e.g. from
     * context menu of a larger element). Leave out to let dropdown manage it.
     */
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
}

/**
 * Closes the dropdown that a menu item is in.
 */
const DropdownCloseContext = createContext<() => void>(() => {});

export function Dropdown({
    trigger,
    children,
    align = 'right',
    position = 'bottom',
    triggerOnContextMenu = false,
    open,
    onOpenChange,
}: DropdownProps) {
    const [openState, setOpenState] = useState(false);
    const isOpen = open ?? openState;
    const setIsOpen = (value: boolean) => {
        setOpenState(value);
        onOpenChange?.(value);
    };
    const dropdownRef = useRef<HTMLDivElement>(null);
    const [openUpward, setOpenUpward] = useState(position === 'top');

    useLayoutEffect(() => {
        if (!isOpen) return;
        if (position === 'auto') {
            const rect = dropdownRef.current?.getBoundingClientRect();
            if (rect) {
                setOpenUpward(rect.top > window.innerHeight - rect.bottom);
            }
        } else {
            setOpenUpward(position === 'top');
        }
    }, [isOpen, position]);

    // Latest setter for the listeners below, which only re-register when
    // the dropdown opens or closes
    const setIsOpenRef = useRef(setIsOpen);
    setIsOpenRef.current = setIsOpen;

    useEffect(() => {
        if (!isOpen) return;

        const handleClickOutside = (event: MouseEvent) => {
            if (
                dropdownRef.current &&
                !dropdownRef.current.contains(event.target as Node)
            ) {
                setIsOpenRef.current(false);
            }
        };
        const handleEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setIsOpenRef.current(false);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleEscape);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleEscape);
        };
    }, [isOpen]);

    const handleContextMenu = (e: React.MouseEvent) => {
        if (triggerOnContextMenu) {
            e.preventDefault();
            setIsOpen(!isOpen);
        }
    };

    return (
        <div ref={dropdownRef} className="relative">
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: trigger element handles keyboard events */}
            {/* biome-ignore lint/a11y/noStaticElementInteractions: wrapper delegates to interactive trigger */}
            <span
                onClick={
                    triggerOnContextMenu ? undefined : () => setIsOpen(!isOpen)
                }
                onContextMenu={handleContextMenu}
                className="contents"
            >
                {trigger}
            </span>
            {isOpen && (
                <div
                    className={cn(
                        'absolute z-50 p-1 min-w-[180px]',
                        FLOATING_PANEL,
                        openUpward ? 'bottom-full mb-1' : 'top-full mt-1',
                        align === 'right' ? 'right-0' : 'left-0',
                    )}
                >
                    <DropdownCloseContext.Provider
                        value={() => setIsOpen(false)}
                    >
                        {children}
                    </DropdownCloseContext.Provider>
                </div>
            )}
        </div>
    );
}

interface DropdownItemProps {
    onClick?: () => void;
    children: ReactNode;
    destructive?: boolean;
    icon?: ReactNode;
}

export function DropdownItem({
    onClick,
    children,
    destructive = false,
    icon,
}: DropdownItemProps) {
    const close = useContext(DropdownCloseContext);
    return (
        <button
            type="button"
            onClick={() => {
                close();
                onClick?.();
            }}
            className={cn(
                MENU_ITEM,
                'focus-visible:focus-ring-field',
                destructive
                    ? 'text-danger-fg hover:bg-danger-subtle'
                    : 'text-fg hover:bg-hover',
            )}
        >
            {icon && (
                <span
                    className={cn(
                        'size-4 shrink-0',
                        !destructive && 'text-fg-muted',
                    )}
                >
                    {icon}
                </span>
            )}
            {children}
        </button>
    );
}

export function DropdownSeparator() {
    return <div className="my-1 border-t border-line" />;
}
