/** biome-ignore-all lint/style/noNonNullAssertion: settings are not actually nullable, since they have default values */
import { useRow } from '@bensku/y-query-react';
import type * as Y from 'yjs';
import {
    CheckboxField,
    RadioField,
    type RadioOption,
    ResetButton,
    SegmentedField,
    type SegmentFieldOption,
} from '@/components/ui/field';
import { PRIVACY_LEVELS, PrivacyBadge } from '@/components/ui/privacy-badge';
import type { ModelPrivacy } from '@/config/schema';
import { DEFAULT_MIN_PRIVACY } from '@/llm/privacy';
import {
    type ToolActivity,
    UserSettingsTable,
    updateUserSettings,
} from '@/tables/user';
import {
    DENSITIES,
    type Density,
    parseTheme,
    THEMES,
    type ThemeChoice,
} from '@/theme/appearance';
import { PaneContent, PaneHeader, SettingsSection } from './ui';

interface GeneralSettingsProps {
    userDoc: Y.Doc;
}

/**
 * Choices for minimum privacy level, with labels that describe the threshold.
 * Training is left out, since it would only exclude models of unknown privacy.
 * Badges are same that model picker shows, for reference.
 */
const MIN_PRIVACY_OPTIONS: RadioOption<ModelPrivacy | 'any'>[] = [
    {
        value: 'any',
        label: 'No restrictions',
        description: 'Including models that may train on your prompts',
        badge: (
            <>
                <PrivacyBadge privacy="training" compact />
                <PrivacyBadge privacy={undefined} compact />
            </>
        ),
    },
    ...(
        [
            ['human-check', 'Not used for training'],
            ['machine-check', 'No routine human review'],
            ['flagged', 'Kept only if flagged'],
            ['zdr', 'Zero data retention'],
        ] as const
    ).map(([value, label]) => ({
        value,
        label,
        description: PRIVACY_LEVELS[value].description,
        badge: <PrivacyBadge privacy={value} compact />,
    })),
];

const THEME_OPTIONS: SegmentFieldOption<ThemeChoice>[] = [
    {
        value: 'system',
        label: 'System',
        description: 'Light or dark, whichever your device uses',
    },
    ...THEMES.map((theme) => ({ value: theme.id, label: theme.label })),
];

const DENSITY_OPTIONS: SegmentFieldOption<Density>[] = DENSITIES.map(
    (density) => ({ value: density.id, label: density.label }),
);

const TOOL_ACTIVITY_OPTIONS: SegmentFieldOption<ToolActivity>[] = [
    {
        value: 'summary',
        label: 'Summary',
        description: 'One line about what the model did; open it for details',
    },
    {
        value: 'steps',
        label: 'Steps',
        description: 'Steps that the model took, similar tool calls grouped',
    },
    {
        value: 'everything',
        label: 'Everything',
        description: 'Every tool call, including code that the model ran',
    },
];

const DEFAULT_SETTINGS = UserSettingsTable.type.parse({ key: 'settings' });

export function GeneralSettings({ userDoc }: GeneralSettingsProps) {
    // Load current settings. If nothing has been edited, load defaults instead
    const settings =
        useRow(userDoc, UserSettingsTable, 'settings', 'content') ??
        UserSettingsTable.type.parse({
            key: 'settings',
        });

    /**
     * Updates a setting value. Pass `undefined` to reset to default.
     */
    const updateSetting = <K extends keyof Omit<typeof settings, 'key'>>(
        key: K,
        value: (typeof settings)[K],
    ) => {
        updateUserSettings(userDoc, {
            [key]: value ?? DEFAULT_SETTINGS[key],
        });
    };

    /**
     * Reset button for a setting, shown when it differs from default.
     */
    const reset = (key: 'showReplySuggestions' | 'sendMessageOn') => (
        <ResetButton
            visible={settings[key] !== DEFAULT_SETTINGS[key]}
            onClick={() => updateSetting(key, undefined)}
        />
    );

    return (
        <div className="flex flex-col h-full">
            <PaneHeader title="General" />
            <PaneContent>
                <SettingsSection>
                    {/* AppearanceSync applies these when they change */}
                    <SegmentedField
                        name="theme"
                        label="Theme"
                        value={parseTheme(settings.theme)}
                        onChange={(v) => updateSetting('theme', v)}
                        options={THEME_OPTIONS}
                    />
                    <SegmentedField
                        name="density"
                        label="Density"
                        value={settings.density!}
                        onChange={(v) => updateSetting('density', v)}
                        options={DENSITY_OPTIONS}
                    />
                </SettingsSection>

                <SettingsSection>
                    <CheckboxField
                        id="showReplySuggestions"
                        label="Show Reply Suggestions"
                        description="Display suggested replies in chat view"
                        checked={settings.showReplySuggestions!}
                        onChange={(v) =>
                            updateSetting('showReplySuggestions', v)
                        }
                        action={reset('showReplySuggestions')}
                    />
                    <SegmentedField
                        name="toolActivity"
                        label="Tool Activity"
                        value={settings.toolActivity!}
                        onChange={(v) => updateSetting('toolActivity', v)}
                        options={TOOL_ACTIVITY_OPTIONS}
                    />
                </SettingsSection>

                <SettingsSection>
                    <RadioField
                        name="minPrivacy"
                        label="Minimum Model Privacy"
                        description="Your messages are never sent to models with worse privacy guarantees than this"
                        value={settings.minPrivacy ?? DEFAULT_MIN_PRIVACY}
                        onChange={(v) => updateSetting('minPrivacy', v)}
                        options={MIN_PRIVACY_OPTIONS}
                        action={
                            <ResetButton
                                visible={
                                    (settings.minPrivacy ??
                                        DEFAULT_MIN_PRIVACY) !==
                                    DEFAULT_MIN_PRIVACY
                                }
                                onClick={() =>
                                    updateSetting('minPrivacy', undefined)
                                }
                            />
                        }
                    />
                </SettingsSection>

                <SettingsSection>
                    <RadioField
                        name="sendMessageOn"
                        label="Enter Key Behavior"
                        value={settings.sendMessageOn!}
                        onChange={(v) => updateSetting('sendMessageOn', v)}
                        action={reset('sendMessageOn')}
                        options={[
                            {
                                value: 'ctrl+enter',
                                label: 'Add new line',
                                description: 'Ctrl+Enter sends the message',
                            },
                            {
                                value: 'enter',
                                label: 'Send message',
                                description: 'Shift+Enter adds a new line',
                            },
                        ]}
                    />
                </SettingsSection>
            </PaneContent>
        </div>
    );
}
