/** biome-ignore-all lint/style/noNonNullAssertion: settings are not actually nullable, since they have default values */
import { useRow } from '@bensku/y-query-react';
import type { ReactNode } from 'react';
import type * as Y from 'yjs';
import { PRIVACY_LEVELS, PrivacyBadge } from '@/components/ui/privacy-badge';
import type { ModelPrivacy } from '@/config/schema';
import { DEFAULT_MIN_PRIVACY } from '@/llm/privacy';
import { UserSettingsTable, updateUserSettings } from '@/tables/user';
import { SettingSelect, SettingToggle } from './controls';

interface GeneralSettingsProps {
    userDoc: Y.Doc;
}

/**
 * Choices for minimum privacy level, with labels that describe the threshold.
 * Training is left out, since it would only exclude models of unknown privacy.
 * Badges are same that model picker shows, for reference.
 */
const MIN_PRIVACY_OPTIONS: {
    value: ModelPrivacy | 'any';
    label: string;
    description?: string;
    badge?: ReactNode;
}[] = [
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

    return (
        <div className="p-6">
            <h3 className="text-sm font-semibold text-gray-900 mb-4">
                General
            </h3>
            <div className="divide-y divide-gray-100">
                <SettingToggle
                    label="Show Reply Suggestions"
                    description="Display suggested replies in chat view"
                    checked={settings.showReplySuggestions!}
                    defaultValue={true}
                    onChange={(v) => updateSetting('showReplySuggestions', v)}
                />

                <SettingToggle
                    label="Show Code Execution"
                    description="Display code that models run in their sandboxes; tools called by the code are always shown"
                    checked={settings.showCodeExecution!}
                    defaultValue={false}
                    onChange={(v) => updateSetting('showCodeExecution', v)}
                />

                <SettingSelect
                    label="Minimum Model Privacy"
                    description="Your messages are never sent to models with worse privacy guarantees than this"
                    value={settings.minPrivacy ?? DEFAULT_MIN_PRIVACY}
                    defaultValue={DEFAULT_MIN_PRIVACY}
                    onChange={(v) => updateSetting('minPrivacy', v)}
                    options={MIN_PRIVACY_OPTIONS}
                />

                <SettingSelect
                    label="Enter Key Behavior"
                    value={settings.sendMessageOn!}
                    defaultValue="ctrl+enter"
                    onChange={(v) => updateSetting('sendMessageOn', v)}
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
            </div>
        </div>
    );
}
