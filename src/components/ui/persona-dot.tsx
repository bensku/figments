import { cn } from '@/utils/cn';
import { authorColor } from '@/utils/colors';

/**
 * Dot in the color that a persona's messages have in conversations, to show
 * which persona is which wherever they are listed.
 *
 * @param persona Id of the persona.
 * @param className For placing the dot in a layout, and its size.
 */
export function PersonaDot({
    persona,
    className,
}: {
    persona: string;
    className?: string;
}) {
    return (
        <span
            className={cn(
                'size-1.5 shrink-0 rounded-full bg-tint-solid',
                className,
            )}
            style={authorColor(false, persona)}
            aria-hidden="true"
        />
    );
}
