interface BaseFeature<T> {
    /**
     * Id of model feature.
     */
    id: string;

    /**
     * User-visible name of feature.
     */
    title: string;

    /**
     * Short description of feature to show on UI.
     */
    description: string;

    /**
     * Default value to use when a new persona is created.
     */
    defaultValue: T;

    /**
     * This feature requires one of these toggle or dummy features to be true.
     */
    requiresToggles?: string[];

    /**
     * Whether to offer this feature in quick customization of presets (next
     * to message input). Other features can only be changed in settings.
     */
    quickSetting?: boolean;
}

export interface SimpleFeature extends BaseFeature<boolean> {
    type: 'toggle';
}

export interface DummyToggleFeature extends BaseFeature<boolean> {
    type: 'dummy';
}

export interface RangedFeature extends BaseFeature<number> {
    type: 'range';

    /**
     * Minimum allowed value.
     */
    min: number;

    /**
     * Maximum allowed value.
     */
    max: number;
}

export interface ChoicefulFeature extends BaseFeature<string> {
    type: 'choice';

    choices: { id: string; title: string }[];
}

export interface TextFeature extends BaseFeature<string> {
    type: 'text';

    /**
     * Placeholder text for the input field.
     */
    placeholder?: string;

    /**
     * Whether to use a multi-line textarea.
     */
    multiline?: boolean;
}

export type Feature =
    | SimpleFeature
    | DummyToggleFeature
    | RangedFeature
    | ChoicefulFeature
    | TextFeature;

import './builtin';

export * from './registry';
