import { ArrowLeft } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { CHECKBOX_CLASS, RADIO_CLASS, SPACING } from './styles';

/**
 * Header bar of a settings pane, optionally with a back button.
 */
export function PaneHeader({
    title,
    onBack,
}: {
    title: string;
    onBack?: () => void;
}) {
    return (
        <div
            className={cn(
                SPACING.HEADER,
                'border-b border-gray-200 flex items-center gap-2 shrink-0',
            )}
        >
            {onBack && (
                <button
                    type="button"
                    onClick={onBack}
                    className="-ml-1 p-0.5 text-gray-400 hover:text-gray-600 transition-colors"
                    aria-label="Back to list"
                >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                </button>
            )}
            <h3 className="text-sm font-medium text-gray-900">{title}</h3>
        </div>
    );
}

/**
 * Scrolling content area of a settings pane. Its children should be
 * {@link SettingsSection}s, which are separated by dividers.
 */
export function PaneContent({ children }: { children: ReactNode }) {
    return (
        <div
            className={cn(
                SPACING.CONTENT,
                'flex-1 min-h-0 overflow-y-auto overflow-x-hidden divide-y divide-gray-100',
            )}
        >
            {children}
        </div>
    );
}

/**
 * Action bar at bottom of a settings pane.
 */
export function PaneFooter({ children }: { children: ReactNode }) {
    return (
        <div
            className={cn(
                SPACING.FOOTER,
                'flex justify-end gap-2 border-t border-gray-200 bg-white shrink-0',
            )}
        >
            {children}
        </div>
    );
}

/**
 * Group of related settings, separated from other sections by a divider.
 */
export function SettingsSection({
    title,
    children,
}: {
    title?: string;
    children: ReactNode;
}) {
    return (
        <section className="py-3 first:pt-0 last:pb-0">
            {title && (
                <h4 className="text-xs font-semibold text-gray-900 mb-2">
                    {title}
                </h4>
            )}
            <div className={SPACING.SECTION_GAP}>{children}</div>
        </section>
    );
}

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
                tone === 'default' && 'text-gray-500',
                tone === 'muted' && 'text-gray-400',
                tone === 'warning' && 'text-amber-700',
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
                'text-xs font-medium',
                muted ? 'text-gray-400' : 'text-gray-700',
                className,
            )}
        >
            {children}
        </label>
    );
}

/**
 * Small text button for secondary actions, such as reset.
 */
export function TextButton({
    onClick,
    children,
    tone = 'gray',
    title,
}: {
    onClick: () => void;
    children: ReactNode;
    tone?: 'gray' | 'blue';
    title?: string;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            title={title}
            className={cn(
                'text-xs shrink-0 transition-colors',
                tone === 'gray'
                    ? 'text-gray-500 hover:text-gray-700'
                    : 'font-medium text-blue-600 hover:text-blue-700',
            )}
        >
            {children}
        </button>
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
        <div className={SPACING.FIELD_GAP}>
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
        <div className={SPACING.FIELD_GAP}>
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
                        <span className="text-xs text-gray-400 shrink-0">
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
        <div className={SPACING.FIELD_GAP}>
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                    <input
                        id={id}
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => onChange(e.target.checked)}
                        disabled={disabled}
                        className={CHECKBOX_CLASS}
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

export interface SegmentOption<T extends string> {
    value: T;
    label: string;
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
    options: SegmentOption<T>[];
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
        <div className={SPACING.FIELD_GAP}>
            <div className="flex items-center justify-between gap-3">
                <span
                    id={`${name}-label`}
                    className="text-xs font-medium text-gray-700"
                >
                    {label}
                </span>
                <div
                    role="radiogroup"
                    aria-labelledby={`${name}-label`}
                    className={cn(
                        'inline-flex shrink-0 rounded-md border border-gray-300 bg-gray-100 p-0.5',
                        disabled && 'opacity-60',
                    )}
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
                                    'block px-2.5 py-0.5 text-xs rounded transition-colors',
                                    'text-gray-600 peer-checked:bg-white peer-checked:text-gray-900 peer-checked:shadow-sm',
                                    'peer-focus-visible:ring-2 peer-focus-visible:ring-blue-500',
                                    disabled
                                        ? 'cursor-not-allowed'
                                        : 'cursor-pointer hover:text-gray-900',
                                )}
                            >
                                {option.label}
                            </span>
                        </label>
                    ))}
                </div>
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
            className={SPACING.SECTION_GAP_SM}
        >
            <div className={SPACING.FIELD_GAP}>
                <div className="flex items-center justify-between gap-2">
                    <span
                        id={`${name}-label`}
                        className="text-xs font-medium text-gray-700"
                    >
                        {label}
                    </span>
                    {action}
                </div>
                {description && (
                    <FieldDescription>{description}</FieldDescription>
                )}
            </div>
            <div className={SPACING.SECTION_GAP_SM}>
                {options.map((option) => (
                    <label
                        key={option.value}
                        className="flex items-start gap-2 cursor-pointer"
                    >
                        <input
                            type="radio"
                            name={name}
                            value={option.value}
                            checked={value === option.value}
                            onChange={() => onChange(option.value)}
                            disabled={disabled}
                            className={cn(RADIO_CLASS, 'mt-px')}
                        />
                        <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                                <span className="text-xs text-gray-700">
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

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: 'primary' | 'secondary';
}

export function Button({
    variant = 'secondary',
    className,
    type = 'button',
    ...props
}: ButtonProps) {
    return (
        <button
            type={type}
            className={cn(
                'inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium rounded-md transition-colors',
                'disabled:opacity-50 disabled:cursor-not-allowed',
                variant === 'primary'
                    ? 'text-white bg-blue-600 hover:bg-blue-700'
                    : 'text-gray-700 bg-white border border-gray-300 hover:bg-gray-50',
                className,
            )}
            {...props}
        />
    );
}
