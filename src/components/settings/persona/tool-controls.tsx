import { Select } from '@/components/ui/select';
import type { ToolFieldMeta } from '@/llm/tool/types';
import { cn } from '@/utils/cn';
import { INPUT_WIDTHS, inputClass } from '../styles';
import { CheckboxField, Field, InlineField, ResetButton } from '../ui';

interface ToolFieldControlProps {
    field: ToolFieldMeta;
    value: unknown;
    isCustomized: boolean;
    onChange: (value: unknown) => void;
    onReset: () => void;
    disabled: boolean;
}

export function ToolFieldControl({
    field,
    value,
    isCustomized,
    onChange,
    onReset,
    disabled,
}: ToolFieldControlProps) {
    const id = `tool-field-${field.key}`;
    const reset = (
        <ResetButton onClick={onReset} visible={isCustomized && !disabled} />
    );

    switch (field.type) {
        case 'int':
        case 'number':
            return (
                <InlineField
                    label={field.key}
                    htmlFor={id}
                    description={field.description}
                    action={reset}
                    hint={
                        field.min != null && field.max != null
                            ? `(${field.min.toLocaleString()} - ${field.max.toLocaleString()})`
                            : field.min != null
                              ? `(min ${field.min.toLocaleString()})`
                              : field.max != null
                                ? `(max ${field.max.toLocaleString()})`
                                : null
                    }
                >
                    <input
                        id={id}
                        type="number"
                        value={value as number}
                        onChange={(e) => onChange(Number(e.target.value))}
                        min={field.min}
                        max={field.max}
                        step={field.type === 'int' ? 1 : undefined}
                        disabled={disabled}
                        className={cn(
                            INPUT_WIDTHS.NUMBER,
                            inputClass('sm', disabled),
                        )}
                    />
                </InlineField>
            );

        case 'enum':
            return (
                <InlineField
                    label={field.key}
                    htmlFor={id}
                    description={field.description}
                    action={reset}
                >
                    <div className={INPUT_WIDTHS.SELECT}>
                        <Select
                            id={id}
                            options={field.values.map((v) => ({
                                value: v,
                                label: v,
                            }))}
                            value={value as string}
                            onChange={(v) => onChange(v)}
                            disabled={disabled}
                            size="sm"
                        />
                    </div>
                </InlineField>
            );

        case 'string':
            return (
                <Field
                    label={field.key}
                    htmlFor={id}
                    description={field.description}
                    action={reset}
                >
                    <input
                        id={id}
                        type="text"
                        value={value as string}
                        onChange={(e) => onChange(e.target.value)}
                        disabled={disabled}
                        className={cn(
                            'block w-full',
                            inputClass('md', disabled),
                        )}
                    />
                </Field>
            );

        case 'boolean':
            return (
                <CheckboxField
                    id={id}
                    label={field.key}
                    description={field.description}
                    checked={value as boolean}
                    onChange={onChange}
                    disabled={disabled}
                    action={reset}
                />
            );
    }
}
