import { cn } from '@/utils/cn';

export interface SegmentOption<T extends string> {
    value: T;
    label: string;
}

interface SegmentedControlProps<T extends string> {
    /**
     * Name of the radio group; must be unique on the page.
     */
    name: string;
    value: T;
    onChange: (value: T) => void;
    options: SegmentOption<T>[];
    disabled?: boolean;
    'aria-label'?: string;
    'aria-labelledby'?: string;
}

/**
 * Choice between a few options, shown as a row of segments.
 */
export function SegmentedControl<T extends string>({
    name,
    value,
    onChange,
    options,
    disabled,
    ...aria
}: SegmentedControlProps<T>) {
    return (
        <div
            role="radiogroup"
            className={cn(
                'inline-flex shrink-0 rounded-control border border-line-strong bg-fill p-0.5',
                disabled && 'opacity-60',
            )}
            {...aria}
        >
            {options.map((option) => (
                <label key={option.value} className="relative">
                    <input
                        type="radio"
                        name={name}
                        value={option.value}
                        checked={value === option.value}
                        onChange={() => onChange(option.value)}
                        disabled={disabled}
                        className="peer sr-only"
                    />
                    <span
                        className={cn(
                            'block px-2.5 py-0.5 text-xs rounded-inner transition-colors',
                            'text-fg-muted peer-checked:bg-surface peer-checked:text-fg peer-checked:shadow-raised',
                            'peer-focus-visible:focus-ring',
                            disabled
                                ? 'cursor-not-allowed'
                                : 'cursor-pointer hover:text-fg',
                        )}
                    >
                        {option.label}
                    </span>
                </label>
            ))}
        </div>
    );
}
