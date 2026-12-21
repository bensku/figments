import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { TextButton } from './button';
import { Checkbox, Radio } from './input';
import { SegmentedControl, type SegmentOption } from './segmented-control';

/** Gap between a field's label, control and description */
const FIELD_GAP = 'space-y-1';

type DescriptionTone = 'default' | 'muted' | 'warning';

export function FieldDescription({
    tone = 'default',
    children,
}: {
    tone?: DescriptionTone;
    children: ReactNode;
}) {
    return (
        <p
            className={cn(
                'text-xs',
                tone === 'default' && 'text-fg-muted',
                tone === 'muted' && 'text-fg-subtle',
                tone === 'warning' && 'text-warning-fg',
            )}
        >
            {children}
        </p>
    );
}

/**
 * Label of a field. Muted labels are used for unavailable settings.
 */
export function FieldLabel({
    htmlFor,
    muted,
    className,
    children,
}: {
    htmlFor?: string;
    muted?: boolean;
    className?: string;
    children: ReactNode;
}) {
    return (
        <label
            htmlFor={htmlFor}
            className={cn(
                'text-sm font-medium',
                muted ? 'text-fg-subtle' : 'text-fg',
                className,
            )}
        >
            {children}
        </label>
    );
}

export function ResetButton({
    onClick,
    visible,
}: {
    onClick: () => void;
    visible: boolean;
}) {
    if (!visible) {
        return null;
    }
    return (
        <TextButton onClick={onClick} title="Reset to default">
            Reset
        </TextButton>
    );
}

interface FieldProps {
    label: ReactNode;
    htmlFor?: string;
    /**
     * Shown below the control.
     */
    description?: ReactNode;
    descriptionTone?: DescriptionTone;
    /**
     * Shown right of label, e.g. a {@link ResetButton}.
     */
    action?: ReactNode;
    muted?: boolean;
    children: ReactNode;
}

/**
 * Setting with label above its control and description below it.
 */
export function Field({
    label,
    htmlFor,
    description,
    descriptionTone,
    action,
    muted,
    children,
}: FieldProps) {
    return (
        <div className={FIELD_GAP}>
            <div className="flex items-center justify-between gap-2">
                <FieldLabel htmlFor={htmlFor} muted={muted}>
                    {label}
                </FieldLabel>
                {action}
            </div>
            {children}
            {description && (
                <FieldDescription tone={muted ? 'muted' : descriptionTone}>
                    {description}
                </FieldDescription>
            )}
        </div>
    );
}

/**
 * Setting with a small control next to its label, and description below.
 */
export function InlineField({
    label,
    htmlFor,
    description,
    descriptionTone,
    hint,
    action,
    muted,
    children,
}: FieldProps & {
    /**
     * Shown right of the control, e.g. range of allowed values.
     */
    hint?: ReactNode;
}) {
    return (
        <div className={FIELD_GAP}>
            <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-1 min-w-0">
                    <FieldLabel
                        htmlFor={htmlFor}
                        muted={muted}
                        className="shrink-0"
                    >
                        {label}
                    </FieldLabel>
                    {children}
                    {hint && (
                        <span className="text-xs text-fg-subtle shrink-0">
                            {hint}
                        </span>
                    )}
                </div>
                {action}
            </div>
            {description && (
                <FieldDescription tone={muted ? 'muted' : descriptionTone}>
                    {description}
                </FieldDescription>
            )}
        </div>
    );
}

interface CheckboxFieldProps {
    id: string;
    label: ReactNode;
    description?: ReactNode;
    checked: boolean;
    onChange: (checked: boolean) => void;
    disabled?: boolean;
    /**
     * Shown right of label, e.g. a {@link ResetButton}.
     */
    action?: ReactNode;
    muted?: boolean;
}

/**
 * On/off setting with checkbox before its label, and description below.
 */
export function CheckboxField({
    id,
    label,
    description,
    checked,
    onChange,
    disabled,
    action,
    muted,
}: CheckboxFieldProps) {
    return (
        <div className={FIELD_GAP}>
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                    <Checkbox
                        id={id}
                        checked={checked}
                        onChange={(e) => onChange(e.target.checked)}
                        disabled={disabled}
                    />
                    <FieldLabel htmlFor={id} muted={muted}>
                        {label}
                    </FieldLabel>
                </div>
                {action}
            </div>
            {description && (
                <div className="ml-5.5">
                    <FieldDescription tone={muted ? 'muted' : 'default'}>
                        {description}
                    </FieldDescription>
                </div>
            )}
        </div>
    );
}

export interface SegmentFieldOption<T extends string> extends SegmentOption<T> {
    /**
     * Shown below the control while this option is selected.
     */
    description?: ReactNode;
}

interface SegmentedFieldProps<T extends string> {
    name: string;
    label: string;
    value: T;
    onChange: (value: T) => void;
    options: SegmentFieldOption<T>[];
    disabled?: boolean;
}

/**
 * Choice between a few options, shown as a row of segments right of the
 * label. Takes less space than radio buttons, so selected option's
 * description is shown below it instead of all descriptions.
 */
export function SegmentedField<T extends string>({
    name,
    label,
    value,
    onChange,
    options,
    disabled,
}: SegmentedFieldProps<T>) {
    const selected = options.find((option) => option.value === value);
    return (
        <div className={FIELD_GAP}>
            <div className="flex items-center justify-between gap-3">
                <span
                    id={`${name}-label`}
                    className="text-sm font-medium text-fg"
                >
                    {label}
                </span>
                <SegmentedControl
                    name={name}
                    aria-labelledby={`${name}-label`}
                    value={value}
                    onChange={onChange}
                    options={options}
                    disabled={disabled}
                />
            </div>
            {selected?.description && (
                <FieldDescription>{selected.description}</FieldDescription>
            )}
        </div>
    );
}

export interface RadioOption<T extends string> {
    value: T;
    label: string;
    description?: string;
    /**
     * Shown after the label, e.g. a badge that the option corresponds to.
     */
    badge?: ReactNode;
}

interface RadioFieldProps<T extends string> {
    name: string;
    label: string;
    description?: string;
    value: T;
    onChange: (value: T) => void;
    options: RadioOption<T>[];
    action?: ReactNode;
    disabled?: boolean;
}

/**
 * Setting with a choice between options that each have a description.
 */
export function RadioField<T extends string>({
    name,
    label,
    description,
    value,
    onChange,
    options,
    action,
    disabled,
}: RadioFieldProps<T>) {
    return (
        <div
            role="radiogroup"
            aria-labelledby={`${name}-label`}
            className="space-y-2"
        >
            <div className={FIELD_GAP}>
                <div className="flex items-center justify-between gap-2">
                    <span
                        id={`${name}-label`}
                        className="text-sm font-medium text-fg"
                    >
                        {label}
                    </span>
                    {action}
                </div>
                {description && (
                    <FieldDescription>{description}</FieldDescription>
                )}
            </div>
            <div className="space-y-2">
                {options.map((option) => (
                    // biome-ignore lint/a11y/noLabelWithoutControl: Radio is an input
                    <label
                        key={option.value}
                        className="flex items-start gap-2 cursor-pointer"
                    >
                        <Radio
                            name={name}
                            value={option.value}
                            checked={value === option.value}
                            onChange={() => onChange(option.value)}
                            disabled={disabled}
                            className="mt-0.75"
                        />
                        <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                                <span className="text-sm text-fg">
                                    {option.label}
                                </span>
                                {option.badge}
                            </div>
                            {option.description && (
                                <FieldDescription>
                                    {option.description}
                                </FieldDescription>
                            )}
                        </div>
                    </label>
                ))}
            </div>
        </div>
    );
}
