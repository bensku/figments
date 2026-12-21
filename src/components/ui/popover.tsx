import {
    type ReactNode,
    type RefObject,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
} from 'react';
import { cn } from '@/utils/cn';
import { FLOATING_PANEL } from './styles';

interface PopoverProps {
    /**
     * Element that the popover is anchored to. It should be the popover's
     * sibling, inside the same relatively positioned parent.
     */
    anchorRef: RefObject<HTMLElement | null>;
    onClose: () => void;
    children: ReactNode;
    className?: string;
}

/**
 * Popover that opens below its anchor, or above it if there is more room
 * there. Closes on click outside of it (or its anchor) and Escape.
 */
export function Popover({
    anchorRef,
    onClose,
    children,
    className,
}: PopoverProps) {
    const ref = useRef<HTMLDivElement>(null);
    const [openUpward, setOpenUpward] = useState(false);

    useLayoutEffect(() => {
        const anchor = anchorRef.current?.getBoundingClientRect();
        if (anchor) {
            setOpenUpward(anchor.top > window.innerHeight - anchor.bottom);
        }
    }, [anchorRef]);

    useEffect(() => {
        const handleClick = (event: MouseEvent) => {
            const target = event.target as Node;
            if (
                !ref.current?.contains(target) &&
                !anchorRef.current?.contains(target)
            ) {
                onClose();
            }
        };
        const handleKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onClose();
            }
        };
        document.addEventListener('mousedown', handleClick);
        document.addEventListener('keydown', handleKey);
        return () => {
            document.removeEventListener('mousedown', handleClick);
            document.removeEventListener('keydown', handleKey);
        };
    }, [anchorRef, onClose]);

    return (
        <div
            ref={ref}
            className={cn(
                'absolute left-0 z-50',
                FLOATING_PANEL,
                openUpward ? 'bottom-full mb-1' : 'top-full mt-1',
                className,
            )}
        >
            {children}
        </div>
    );
}
