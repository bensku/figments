import { Select } from '@/components/ui/select';
import type {
    ChoicefulFeature,
    DummyToggleFeature,
    RangedFeature,
    SimpleFeature,
    TextFeature,
} from '@/llm/feature';
import { cn } from '@/utils/cn';
import { INPUT_WIDTHS, inputClass } from '../styles';
import { CheckboxField, Field, InlineField, ResetButton } from '../ui';
import { CollapsibleTextarea } from './collapsible-textarea';

interface ToggleFeatureControlProps {
    feature: SimpleFeature;
    value: boolean;
    isCustomized: boolean;
    onChange: (value: boolean) => void;
    onReset: () => void;
    disabled: boolean;
    available: boolean;
    requiresText?: string;
}

export function ToggleFeatureControl({
    feature,
    value,
    isCustomized,
    onChange,
    onReset,
    disabled,
    available,
    requiresText,
}: ToggleFeatureControlProps) {
    return (
        <CheckboxField
            id={`feature-${feature.id}`}
            label={feature.title}
            description={available ? feature.description : requiresText}
            checked={value}
            onChange={onChange}
            disabled={disabled || !available}
            muted={!available}
            action={
                <ResetButton
                    onClick={onReset}
                    visible={isCustomized && !disabled && available}
                />
            }
        />
    );
}

interface DummyFeatureControlProps {
    feature: DummyToggleFeature;
}

export function DummyFeatureControl({ feature }: DummyFeatureControlProps) {
    return (
        <CheckboxField
            id={`feature-${feature.id}`}
            label={feature.title}
            description={feature.description}
            checked={true}
            onChange={() => {}}
            disabled={true}
            muted={true}
        />
    );
}

interface RangeFeatureControlProps {
    feature: RangedFeature;
    value: number;
    isCustomized: boolean;
    onChange: (value: number) => void;
    onReset: () => void;
    disabled: boolean;
    available: boolean;
    requiresText?: string;
}

export function RangeFeatureControl({
    feature,
    value,
    isCustomized,
    onChange,
    onReset,
    disabled,
    available,
    requiresText,
}: RangeFeatureControlProps) {
    return (
        <InlineField
            label={feature.title}
            htmlFor={`feature-${feature.id}`}
            description={available ? feature.description : requiresText}
            muted={!available}
            hint={`(${feature.min.toLocaleString()} - ${feature.max.toLocaleString()})`}
            action={
                <ResetButton
                    onClick={onReset}
                    visible={isCustomized && !disabled && available}
                />
            }
        >
            <input
                id={`feature-${feature.id}`}
                type="number"
                value={value}
                onChange={(e) => onChange(Number(e.target.value))}
                min={feature.min}
                max={feature.max}
                disabled={disabled || !available}
                className={cn(
                    INPUT_WIDTHS.NUMBER,
                    inputClass('sm', disabled || !available),
                )}
            />
        </InlineField>
    );
}

interface ChoiceFeatureControlProps {
    feature: ChoicefulFeature;
    value: string;
    isCustomized: boolean;
    onChange: (value: string) => void;
    onReset: () => void;
    disabled: boolean;
    available: boolean;
    requiresText?: string;
}

export function ChoiceFeatureControl({
    feature,
    value,
    isCustomized,
    onChange,
    onReset,
    disabled,
    available,
    requiresText,
}: ChoiceFeatureControlProps) {
    return (
        <InlineField
            label={feature.title}
            htmlFor={`${feature.id}-choice`}
            description={available ? feature.description : requiresText}
            muted={!available}
            action={
                <ResetButton
                    onClick={onReset}
                    visible={isCustomized && !disabled && available}
                />
            }
        >
            <div className={INPUT_WIDTHS.SELECT}>
                <Select
                    id={`${feature.id}-choice`}
                    options={feature.choices.map(
                        (choice: { id: string; title: string }) => ({
                            value: choice.id,
                            label: choice.title,
                        }),
                    )}
                    value={value}
                    onChange={onChange}
                    disabled={disabled || !available}
                    size="sm"
                />
            </div>
        </InlineField>
    );
}

interface TextFeatureControlProps {
    feature: TextFeature;
    value: string;
    isCustomized: boolean;
    onChange: (value: string) => void;
    onReset: () => void;
    disabled: boolean;
    available: boolean;
    requiresText?: string;
    isExpanded?: boolean;
    onExpand?: () => void;
    onCollapse?: () => void;
}

export function TextFeatureControl({
    feature,
    value,
    isCustomized,
    onChange,
    onReset,
    disabled,
    available,
    requiresText,
    isExpanded,
    onExpand,
    onCollapse,
}: TextFeatureControlProps) {
    // For multiline fields with expand/collapse callbacks, use CollapsibleTextarea
    const isCollapsible = feature.multiline && onExpand && onCollapse;

    if (isCollapsible) {
        return (
            <CollapsibleTextarea
                id={`feature-${feature.id}`}
                label={feature.title}
                value={value}
                onChange={onChange}
                placeholder={feature.placeholder}
                description={available ? feature.description : requiresText}
                disabled={disabled || !available}
                isExpanded={isExpanded ?? false}
                onExpand={onExpand}
                onCollapse={() => {
                    onReset();
                    onCollapse();
                }}
            />
        );
    }

    // Non-collapsible text fields (single-line or multiline without expand/collapse)
    const inactive = disabled || !available;
    return (
        <Field
            label={feature.title}
            htmlFor={`feature-${feature.id}`}
            description={available ? feature.description : requiresText}
            muted={!available}
            action={
                <ResetButton
                    onClick={onReset}
                    visible={isCustomized && !disabled && available}
                />
            }
        >
            {feature.multiline ? (
                <textarea
                    id={`feature-${feature.id}`}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    disabled={inactive}
                    placeholder={feature.placeholder}
                    rows={2}
                    className={cn(
                        'block w-full resize-none overflow-hidden',
                        inputClass('md', inactive),
                    )}
                />
            ) : (
                <input
                    id={`feature-${feature.id}`}
                    type="text"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    disabled={inactive}
                    placeholder={feature.placeholder}
                    className={cn('block w-full', inputClass('md', inactive))}
                />
            )}
        </Field>
    );
}
