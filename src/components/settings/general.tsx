/** biome-ignore-all lint/style/noNonNullAssertion: settings are not actually nullable, since they have default values */
import { useRow } from '@bensku/y-query-react';
import type * as Y from 'yjs';
import { PRIVACY_LEVELS, PrivacyBadge } from '@/components/ui/privacy-badge';
import type { ModelPrivacy } from '@/config/schema';
import { DEFAULT_MIN_PRIVACY } from '@/llm/privacy';
import { UserSettingsTable, updateUserSettings } from '@/tables/user';
import {
    CheckboxField,
    PaneContent,
    PaneHeader,
    RadioField,
    type RadioOption,
    ResetButton,
    SettingsSection,
} from './ui';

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
    const reset = (
        key: 'showReplySuggestions' | 'showCodeExecution' | 'sendMessageOn',
    ) => (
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
                    <CheckboxField
                        id="showCodeExecution"
                        label="Show Code Execution"
                        description="Display code that models run in their sandboxes; tools called by the code are always shown"
                        checked={settings.showCodeExecution!}
                        onChange={(v) => updateSetting('showCodeExecution', v)}
                        action={reset('showCodeExecution')}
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
