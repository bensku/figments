import { cn } from '@/utils/cn';
import { fieldClass } from './input';
import type { ControlSize } from './styles';

interface SelectOption {
    value: string;
    label: string;
}

interface SelectProps {
    options: SelectOption[];
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    disabled?: boolean;
    id?: string;
    size?: ControlSize;
}

export function Select({
    options,
    value,
    onChange,
    placeholder = 'Select...',
    disabled = false,
    id,
    size = 'md',
}: SelectProps) {
    return (
        <select
            id={id}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled}
            className={cn('block w-full', fieldClass(size))}
        >
            {!value && (
                <option value="" disabled>
                    {placeholder}
                </option>
            )}
            {options.map((option) => (
                <option key={option.value} value={option.value}>
                    {option.label}
                </option>
            ))}
        </select>
    );
}
