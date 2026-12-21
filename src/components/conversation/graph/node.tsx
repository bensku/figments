import { authorColor } from '@/utils/colors';
import type { ConversationNode } from '../types';

interface TreeNodeProps {
    node: ConversationNode;
    personaTitle: string | undefined;
    x: number;
    y: number;
    width: number;
    height: number;
    isOnPath: boolean;
    isSelected: boolean;
    onClick: () => void;
    onDoubleClick: () => void;
    onGoTo: () => void;
}

/**
 * Renders a single node in the graph view.
 */
export function TreeNode({
    node,
    personaTitle,
    x,
    y,
    width,
    height,
    isOnPath,
    isSelected,
    onClick,
    onDoubleClick,
    onGoTo,
}: TreeNodeProps) {
    const isUser = node.role === 'user';

    // Classes that color parts of the node, in author's color
    const colors = isSelected
        ? {
              box: 'fill-tint-solid stroke-tint-fg',
              text: 'fill-on-tint',
              // Inverted, to stand out from the box
              button: 'fill-on-tint',
              buttonText: 'fill-tint-solid',
          }
        : {
              box: `fill-tint-soft ${isOnPath ? 'stroke-tint-solid' : 'stroke-tint-line'}`,
              text: 'fill-tint-fg',
              button: isOnPath ? 'fill-tint-solid' : 'fill-tint-line',
              buttonText: isOnPath ? 'fill-on-tint' : 'fill-tint-fg',
          };

    return (
        // biome-ignore lint/a11y/useSemanticElements: SVG <g> elements cannot be replaced with <button>
        <g
            className="cursor-pointer"
            style={authorColor(isUser, node.author)}
            onClick={onClick}
            onDoubleClick={onDoubleClick}
            tabIndex={0}
            role="button"
            onKeyDown={(e) => {
                if (e.key === 'Enter') {
                    if (isSelected) {
                        onGoTo();
                    } else {
                        onClick();
                    }
                }
            }}
            aria-label={`${node.role} message: ${node.summary || 'No summary'}`}
            aria-pressed={isSelected}
        >
            {/* Tooltip with full summary */}
            <title>{node.summary || 'No summary'}</title>

            {/* Main rectangle */}
            <rect
                x={x}
                y={y}
                width={width}
                height={height}
                rx={8}
                strokeWidth={isSelected ? 3 : 2}
                // Corners follow the theme where CSS can set them
                className={`transition-all duration-150 [rx:var(--radius-container)] ${colors.box}`}
            />

            {/* Role label */}
            <text
                x={x + 8}
                y={y + 16}
                fontSize={10}
                className={`font-semibold uppercase tracking-wide select-none ${colors.text}`}
                style={{ pointerEvents: 'none' }}
            >
                {isUser ? 'YOU' : personaTitle || 'Assistant'}
            </text>

            {/* Summary text (2 lines, truncated) */}
            {wrapText(node.summary || 'No summary', 24).map((line, i) => (
                <text
                    // biome-ignore lint/suspicious/noArrayIndexKey: Indices are stable within a single render
                    key={i}
                    x={x + 8}
                    y={y + 34 + i * 14}
                    fontSize={11}
                    className={`select-none ${colors.text}`}
                    style={{ pointerEvents: 'none' }}
                >
                    {line}
                </text>
            ))}

            {/* "Go to" button - small corner overlay */}
            {/* biome-ignore lint/a11y/useSemanticElements: SVG <g> elements cannot be replaced with <button> */}
            <g
                onClick={(e) => {
                    e.stopPropagation();
                    onGoTo();
                }}
                onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.stopPropagation();
                        e.preventDefault();
                        onGoTo();
                    }
                }}
                className="cursor-pointer"
                role="button"
                tabIndex={0}
                aria-label="Go to this message in conversation view"
            >
                <circle
                    cx={x + width - 6}
                    cy={y + height - 6}
                    r={10}
                    className={`hover:opacity-80 transition-opacity ${colors.button}`}
                />
                <text
                    x={x + width - 6}
                    y={y + height - 2}
                    fontSize={10}
                    textAnchor="middle"
                    className={`select-none ${colors.buttonText}`}
                    style={{ pointerEvents: 'none' }}
                >
                    →
                </text>
            </g>
        </g>
    );
}

/**
 * Wraps text into multiple lines, with the last line truncated if needed.
 */
function wrapText(text: string, lineLength: number, maxLines = 2): string[] {
    const words = text.split(' ');
    const lines: string[] = [];
    let currentLine = '';

    for (const word of words) {
        const testLine = currentLine ? `${currentLine} ${word}` : word;
        if (testLine.length <= lineLength) {
            currentLine = testLine;
        } else {
            if (currentLine) {
                lines.push(currentLine);
                if (lines.length >= maxLines) break;
            }
            currentLine =
                word.length > lineLength ? word.slice(0, lineLength) : word;
        }
    }

    if (currentLine && lines.length < maxLines) {
        lines.push(currentLine);
    }

    // Truncate last line if there's more content
    const lastLine = lines[lines.length - 1];
    if (
        lines.length === maxLines &&
        lastLine &&
        words.join(' ').length > lines.join(' ').length
    ) {
        if (lastLine.length >= lineLength - 1) {
            lines[lines.length - 1] = `${lastLine.slice(0, lineLength - 1)}…`;
        } else {
            lines[lines.length - 1] = `${lastLine}…`;
        }
    }

    return lines.length > 0 ? lines : ['No summary'];
}
