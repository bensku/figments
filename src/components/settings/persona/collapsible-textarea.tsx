import type { RefObject } from 'react';
import { cn } from '@/utils/cn';
import { inputClass } from '../styles';
import { Field, TextButton } from '../ui';

interface CollapsibleTextareaProps {
    id: string;
    label: string;
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    description?: string;
    disabled?: boolean;
    isExpanded: boolean;
    onExpand: () => void;
    onCollapse: () => void;
    textareaRef?: RefObject<HTMLTextAreaElement | null>;
    onAdjustHeight?: () => void;
}

export function CollapsibleTextarea({
    id,
    label,
    value,
    onChange,
    placeholder,
    description,
    disabled = false,
    isExpanded,
    onExpand,
    onCollapse,
    textareaRef,
    onAdjustHeight,
}: CollapsibleTextareaProps) {
    // Show "+ Add" button when collapsed (for editable fields)
    if (!isExpanded && !disabled) {
        return (
            <TextButton tone="blue" onClick={onExpand}>
                + Add {label}
            </TextButton>
        );
    }

    // Hide completely when collapsed in read-only mode
    if (!isExpanded) {
        return null;
    }

    return (
        <Field
            label={label}
            htmlFor={id}
            description={description}
            action={
                !disabled && (
                    <TextButton onClick={onCollapse}>Remove</TextButton>
                )
            }
        >
            <textarea
                ref={textareaRef}
                id={id}
                value={value}
                onChange={(e) => {
                    onChange(e.target.value);
                    onAdjustHeight?.();
                }}
                disabled={disabled}
                placeholder={placeholder}
                rows={2}
                className={cn(
                    'block w-full resize-none overflow-hidden',
                    inputClass('md', disabled),
                )}
            />
        </Field>
    );
}
