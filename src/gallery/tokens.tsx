import { cn } from '@/utils/cn';
import { type PaletteColor, tint } from '@/utils/colors';
import { Sample, Section } from './layout';

/**
 * Background colors, as classes; Tailwind needs to see them whole.
 */
const BACKGROUNDS = [
    'bg-surface',
    'bg-surface-sunken',
    'bg-surface-raised',
    'bg-fill',
    'bg-hover',
    'bg-selected',
    'bg-scrim',
    'bg-line',
    'bg-line-strong',
    'bg-code-surface',
];

const ACCENTS = [
    'bg-accent',
    'bg-accent-hover',
    'bg-accent-subtle',
    'bg-danger',
    'bg-danger-hover',
    'bg-danger-subtle',
    'bg-warning-subtle',
    'bg-success-subtle',
];

const TEXTS = [
    'text-fg',
    'text-fg-muted',
    'text-fg-subtle',
    'text-accent-fg',
    'text-link',
    'text-danger-fg',
    'text-warning-fg',
    'text-success-fg',
];

/**
 * Text colors with backgrounds that they must be readable on.
 */
const PAIRS = [
    'bg-accent text-on-accent',
    'bg-accent-hover text-on-accent',
    'bg-danger text-on-danger',
    'bg-accent-subtle text-accent-fg',
    'bg-danger-subtle text-danger-fg',
    'bg-warning-subtle text-warning-fg',
    'bg-success-subtle text-success-fg',
    'bg-fill text-fg-muted',
    'bg-surface-sunken text-fg-muted',
    'bg-code-surface text-code-fg',
];

const SYNTAX = [
    'text-syntax-keyword',
    'text-syntax-string',
    'text-syntax-comment',
    'text-syntax-number',
    'text-syntax-function',
    'text-syntax-variable',
];

/**
 * Colors of the palette: the one for the user, then the rest.
 */
const PALETTE: PaletteColor[] = ['user', 1, 2, 3, 4, 5, 6, 7, 8];

const RADII = [
    'rounded-control',
    'rounded-container',
    'rounded-badge',
    'rounded-inner',
];

const SHADOWS = ['shadow-raised', 'shadow-overlay', 'shadow-dialog'];

const SPACINGS = [
    ['control-sm', 'w-control-sm'],
    ['control-md', 'w-control-md'],
    ['control-x', 'w-control-x'],
    ['row-y', 'w-row-y'],
    ['panel', 'w-panel'],
    ['stack', 'w-stack'],
    ['section', 'w-section'],
] as const;

/**
 * Name of a token, from a class that uses it.
 */
function tokenName(className: string) {
    return className.replace(/^[a-z]+-/, '');
}

function Swatch({ className }: { className: string }) {
    return (
        <div className="w-28">
            <div
                className={cn(
                    'h-10 rounded-control border border-line',
                    className,
                )}
            />
            <div className="mt-1 text-2xs font-mono text-fg-muted">
                {tokenName(className)}
            </div>
        </div>
    );
}

export function TokenGallery() {
    return (
        <Section title="Tokens">
            <Sample label="Backgrounds and lines">
                {BACKGROUNDS.map((c) => (
                    <Swatch key={c} className={c} />
                ))}
            </Sample>
            <Sample label="Accent and status">
                {ACCENTS.map((c) => (
                    <Swatch key={c} className={c} />
                ))}
            </Sample>
            <Sample
                label="Text, on each surface"
                className="grid grid-cols-3 gap-2"
            >
                {['bg-surface', 'bg-surface-sunken', 'bg-surface-raised'].map(
                    (surface) => (
                        <div
                            key={surface}
                            className={cn(
                                'p-panel rounded-container border border-line space-y-1',
                                surface,
                            )}
                        >
                            {TEXTS.map((c) => (
                                <div key={c} className={cn('text-sm', c)}>
                                    {tokenName(c)} on {tokenName(surface)}
                                </div>
                            ))}
                        </div>
                    ),
                )}
            </Sample>
            <Sample label="Text on colored backgrounds">
                {PAIRS.map((c) => (
                    <div
                        key={c}
                        className={cn(
                            'px-control-x py-1 rounded-control text-sm',
                            c,
                        )}
                    >
                        {c.split(' ').map(tokenName).reverse().join(' on ')}
                    </div>
                ))}
            </Sample>
            <Sample
                label="Syntax, on code surface"
                className="flex flex-wrap gap-4 px-control-x py-2 rounded-control bg-code-surface font-mono text-sm"
            >
                <span className="text-code-fg">code-fg</span>
                {SYNTAX.map((c) => (
                    <span key={c} className={c}>
                        {tokenName(c)}
                    </span>
                ))}
            </Sample>
            <Sample
                label="Palette, and tints made of each color: the user, then the rest"
                className="grid grid-cols-9 gap-2"
            >
                {PALETTE.map((color) => (
                    <div
                        key={color}
                        className="space-y-1 text-xs"
                        style={tint(color)}
                    >
                        <div className="px-2 py-1 rounded-control bg-tint-solid text-on-tint">
                            {color}
                        </div>
                        <div className="px-2 py-1 rounded-control border border-tint-line bg-tint-soft text-tint-fg">
                            soft
                        </div>
                        <div className="px-2 py-1 font-medium text-tint-fg">
                            fg
                        </div>
                    </div>
                ))}
            </Sample>
            <Sample
                label="Canvases of conversations and graphs"
                className="grid grid-cols-2 gap-2"
            >
                {['bg-chat-canvas', 'bg-graph-canvas'].map((canvas) => (
                    <div
                        key={canvas}
                        className={cn(
                            'h-72 p-panel flex flex-col justify-between rounded-container border border-line',
                            canvas,
                        )}
                    >
                        {['items-start', 'items-center', 'items-end'].map(
                            (side) => (
                                <div
                                    key={side}
                                    className={cn('flex flex-col', side)}
                                >
                                    {TEXTS.slice(0, 3).map((c) => (
                                        <span
                                            key={c}
                                            className={cn('text-sm', c)}
                                        >
                                            {tokenName(c)} on{' '}
                                            {tokenName(canvas)}
                                        </span>
                                    ))}
                                </div>
                            ),
                        )}
                    </div>
                ))}
            </Sample>
            <Sample label="Radii" className="flex flex-wrap gap-4">
                {RADII.map((c) => (
                    <div key={c} className="w-28">
                        <div
                            className={cn(
                                'h-10 border border-line-strong bg-surface-sunken',
                                c,
                            )}
                        />
                        <div className="mt-1 text-2xs font-mono text-fg-muted">
                            {tokenName(c)}
                        </div>
                    </div>
                ))}
            </Sample>
            <Sample
                label="Shadows, default border and focus indicators"
                className="flex flex-wrap gap-6 pb-2"
            >
                {SHADOWS.map((c) => (
                    <div
                        key={c}
                        className={cn(
                            'w-28 h-12 flex items-center justify-center rounded-container bg-surface-raised text-2xs font-mono text-fg-muted',
                            c,
                        )}
                    >
                        {tokenName(c)}
                    </div>
                ))}
                <div className="w-28 h-12 flex items-center justify-center rounded-container border border-line text-2xs font-mono text-fg-muted">
                    border
                </div>
                <div className="w-28 h-12 flex items-center justify-center rounded-control focus-ring text-2xs font-mono text-fg-muted">
                    focus-ring
                </div>
                <div className="w-28 h-12 flex items-center justify-center rounded-control border border-line-strong focus-ring-field text-2xs font-mono text-fg-muted">
                    focus-ring-field
                </div>
            </Sample>
            <Sample label="Density" className="space-y-1">
                {SPACINGS.map(([name, width]) => (
                    <div key={name} className="flex items-center gap-2">
                        <span className="w-24 text-2xs font-mono text-fg-muted">
                            {name}
                        </span>
                        <span className={cn('h-2 bg-accent', width)} />
                    </div>
                ))}
            </Sample>
            <Sample label="Typography" className="space-y-1">
                <p className="font-sans text-sm">
                    font-sans: The quick brown fox jumps over the lazy dog
                </p>
                <p className="font-prose text-prose">
                    font-prose, text-prose: The quick brown fox jumps over the
                    lazy dog
                </p>
                <p className="font-mono text-sm">
                    font-mono: The quick brown fox jumps over the lazy dog
                </p>
                <p className="text-2xs">text-2xs: The quick brown fox</p>
            </Sample>
        </Section>
    );
}
