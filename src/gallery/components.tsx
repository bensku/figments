import {
    Copy,
    House,
    MoreHorizontal,
    Paperclip,
    Pencil,
    Plus,
    Search,
    Send,
    Trash2,
} from 'lucide-react';
import { useRef, useState } from 'react';
import {
    sourceBadgeColors,
    sourceLabels,
} from '@/components/settings/persona/constants';
import type { PersonaSource } from '@/components/settings/persona/persona-card';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button, TextButton } from '@/components/ui/button';
import { Callout } from '@/components/ui/callout';
import { Card } from '@/components/ui/card';
import { ConfirmDialog, ErrorDialog } from '@/components/ui/confirm-dialog';
import {
    Dropdown,
    DropdownItem,
    DropdownSeparator,
} from '@/components/ui/dropdown';
import { EmptyState } from '@/components/ui/empty-state';
import {
    CheckboxField,
    Field,
    InlineField,
    RadioField,
    ResetButton,
    SegmentedField,
} from '@/components/ui/field';
import { IconButton } from '@/components/ui/icon-button';
import { Textarea, TextInput } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { NavItem } from '@/components/ui/nav-item';
import { PersonaDot } from '@/components/ui/persona-dot';
import { Popover } from '@/components/ui/popover';
import { PRIVACY_LEVELS, PrivacyBadge } from '@/components/ui/privacy-badge';
import { RegionBadge } from '@/components/ui/region-badge';
import { Select } from '@/components/ui/select';
import { Tabs } from '@/components/ui/tabs';
import { VendorIcon } from '@/components/ui/vendor-icon';
import type { ModelPrivacy } from '@/config/schema';
import type { PaletteColor } from '@/utils/colors';
import { Sample, Section } from './layout';

const SELECT_OPTIONS = [
    { value: 'a', label: 'Option A' },
    { value: 'b', label: 'Option B' },
];

const PALETTE: PaletteColor[] = [1, 2, 3, 4, 5, 6, 7, 8];

const VENDORS = ['anthropic', 'openai', 'google', 'mistral', 'x-ai', 'other'];

function Buttons() {
    const [pressed, setPressed] = useState(true);
    return (
        <>
            <Sample label="Button">
                <Button variant="primary">
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    Primary
                </Button>
                <Button>Secondary</Button>
                <Button
                    aria-pressed={pressed}
                    onClick={() => setPressed(!pressed)}
                >
                    Toggle
                </Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="danger">Danger</Button>
                <Button variant="danger-ghost">Danger ghost</Button>
                <Button variant="primary" disabled>
                    Disabled
                </Button>
                <Button disabled>Disabled</Button>
            </Sample>
            <Sample label="Button, small">
                <Button size="sm" variant="primary">
                    Primary
                </Button>
                <Button size="sm">Secondary</Button>
                <Button size="sm" variant="ghost">
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    Ghost
                </Button>
                <Button size="sm" variant="danger-ghost">
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Danger ghost
                </Button>
                <TextButton onClick={() => {}}>Text button</TextButton>
                <TextButton tone="link" onClick={() => {}}>
                    Link text button
                </TextButton>
            </Sample>
            <Sample label="IconButton">
                <IconButton label="Copy">
                    <Copy className="w-4 h-4" aria-hidden="true" />
                </IconButton>
                <IconButton label="Copy, accent" tone="accent">
                    <Copy className="w-4 h-4" aria-hidden="true" />
                </IconButton>
                <IconButton label="Delete" tone="danger">
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                </IconButton>
                <IconButton label="Small" size="sm">
                    <Copy className="w-4 h-4" aria-hidden="true" />
                </IconButton>
                <IconButton label="Raised" variant="raised">
                    <Copy className="w-4 h-4" aria-hidden="true" />
                </IconButton>
                <IconButton
                    label="Raised, danger"
                    variant="raised"
                    tone="danger"
                >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                </IconButton>
                <IconButton label="Primary" variant="primary">
                    <Send className="w-4 h-4" aria-hidden="true" />
                </IconButton>
                <IconButton label="Disabled" variant="primary" disabled>
                    <Send className="w-4 h-4" aria-hidden="true" />
                </IconButton>
                <IconButton label="Link" href="/gallery">
                    <House className="w-4 h-4" aria-hidden="true" />
                </IconButton>
            </Sample>
        </>
    );
}

function Inputs() {
    const [select, setSelect] = useState('a');
    return (
        <>
            <Sample label="TextInput, Select and Button next to each other">
                <TextInput
                    aria-label="Empty"
                    placeholder="Placeholder"
                    className="w-40"
                />
                <TextInput
                    aria-label="With value"
                    defaultValue="Value"
                    className="w-32"
                />
                <TextInput
                    aria-label="Disabled"
                    defaultValue="Disabled"
                    disabled
                    className="w-32"
                />
                <TextInput
                    type="search"
                    aria-label="With icon"
                    icon={<Search className="w-full h-full" />}
                    placeholder="Filter"
                    className="w-40"
                />
                <div className="w-32">
                    <Select
                        options={SELECT_OPTIONS}
                        value={select}
                        onChange={setSelect}
                    />
                </div>
                <Button>Button</Button>
                <IconButton label="Icon button" variant="raised">
                    <Copy className="w-4 h-4" aria-hidden="true" />
                </IconButton>
            </Sample>
            <Sample label="Small controls">
                <TextInput
                    type="number"
                    size="sm"
                    aria-label="Number"
                    defaultValue={42}
                    className="w-20"
                />
                <TextInput
                    type="search"
                    size="sm"
                    aria-label="Small with icon"
                    icon={<Search className="w-full h-full" />}
                    placeholder="Search"
                    className="w-36"
                />
                <div className="w-28">
                    <Select
                        size="sm"
                        options={SELECT_OPTIONS}
                        value={select}
                        onChange={setSelect}
                    />
                </div>
                <div className="w-28">
                    <Select
                        size="sm"
                        options={SELECT_OPTIONS}
                        value={select}
                        onChange={setSelect}
                        disabled
                    />
                </div>
                <Button size="sm">Button</Button>
                <IconButton label="Icon button" size="sm">
                    <Copy className="w-4 h-4" aria-hidden="true" />
                </IconButton>
            </Sample>
            <Sample
                label="Textarea"
                className="flex flex-wrap items-start gap-2"
            >
                <div className="relative w-96">
                    <Textarea
                        rows={2}
                        aria-label="Message"
                        placeholder="Type a message..."
                        className="w-full resize-none pr-20"
                    />
                    <div className="absolute right-1.5 bottom-1.5 flex items-center gap-1">
                        <IconButton label="Attach file">
                            <Paperclip className="w-4 h-4" aria-hidden="true" />
                        </IconButton>
                        <IconButton label="Send" variant="primary">
                            <Send className="w-4 h-4" aria-hidden="true" />
                        </IconButton>
                    </div>
                </div>
                <Textarea
                    rows={1}
                    aria-label="One row"
                    defaultValue="One row"
                    className="w-40 resize-none"
                />
                <Textarea
                    rows={2}
                    size="sm"
                    aria-label="Small"
                    defaultValue="Small"
                    className="w-40 resize-none"
                />
                <Textarea
                    rows={2}
                    aria-label="Disabled"
                    defaultValue="Disabled"
                    disabled
                    className="w-40 resize-none"
                />
            </Sample>
        </>
    );
}

function Fields() {
    const [checked, setChecked] = useState(true);
    const [segment, setSegment] = useState<'enter' | 'ctrl'>('ctrl');
    const [radio, setRadio] = useState<'any' | 'zdr'>('any');
    return (
        <Sample label="Fields" className="grid grid-cols-2 gap-x-8 gap-y-stack">
            <div className="space-y-stack">
                <Field
                    label="Field"
                    htmlFor="gallery-field"
                    description="Description of the field"
                    action={<ResetButton visible onClick={() => {}} />}
                >
                    <TextInput
                        id="gallery-field"
                        defaultValue="Value"
                        className="w-full"
                    />
                </Field>
                <Field
                    label="Muted field with a warning"
                    htmlFor="gallery-muted"
                    description="Not supported by this model"
                    descriptionTone="warning"
                >
                    <TextInput id="gallery-muted" disabled className="w-full" />
                </Field>
                <InlineField
                    label="InlineField"
                    htmlFor="gallery-inline"
                    hint="(0–2)"
                    description="Description of the field"
                >
                    <TextInput
                        id="gallery-inline"
                        type="number"
                        size="sm"
                        defaultValue={1}
                        className="w-20"
                    />
                </InlineField>
            </div>
            <div className="space-y-stack">
                <CheckboxField
                    id="gallery-checkbox"
                    label="CheckboxField"
                    description="Description of the field"
                    checked={checked}
                    onChange={setChecked}
                />
                <CheckboxField
                    id="gallery-checkbox-disabled"
                    label="Disabled and muted"
                    checked={false}
                    onChange={() => {}}
                    disabled
                    muted
                />
                <SegmentedField
                    name="gallery-segmented"
                    label="SegmentedField"
                    value={segment}
                    onChange={setSegment}
                    options={[
                        {
                            value: 'enter',
                            label: 'Enter',
                            description: 'Shift+Enter adds a new line',
                        },
                        {
                            value: 'ctrl',
                            label: 'Ctrl+Enter',
                            description: 'Enter adds a new line',
                        },
                    ]}
                />
                <RadioField
                    name="gallery-radio"
                    label="RadioField"
                    description="Description of the field"
                    value={radio}
                    onChange={setRadio}
                    options={[
                        {
                            value: 'any',
                            label: 'No restrictions',
                            description: 'Description of the option',
                        },
                        {
                            value: 'zdr',
                            label: 'Zero data retention',
                            badge: <PrivacyBadge privacy="zdr" compact />,
                        },
                    ]}
                />
            </div>
        </Sample>
    );
}

function Overlays() {
    const [dialog, setDialog] = useState<
        'modal' | 'confirm' | 'danger' | 'error' | null
    >(null);
    const [popover, setPopover] = useState(false);
    const popoverButton = useRef<HTMLButtonElement>(null);
    const close = () => setDialog(null);
    return (
        <Sample label="Dialogs, Dropdown and Popover">
            <Button onClick={() => setDialog('modal')}>Modal</Button>
            <Button onClick={() => setDialog('confirm')}>ConfirmDialog</Button>
            <Button onClick={() => setDialog('danger')}>
                ConfirmDialog, danger
            </Button>
            <Button onClick={() => setDialog('error')}>ErrorDialog</Button>
            <Dropdown
                align="left"
                trigger={
                    <IconButton label="Dropdown" variant="raised">
                        <MoreHorizontal
                            className="w-4 h-4"
                            aria-hidden="true"
                        />
                    </IconButton>
                }
            >
                <DropdownItem icon={<Pencil className="w-full h-full" />}>
                    Rename
                </DropdownItem>
                <DropdownItem icon={<Copy className="w-full h-full" />}>
                    Duplicate
                </DropdownItem>
                <DropdownSeparator />
                <DropdownItem
                    destructive
                    icon={<Trash2 className="w-full h-full" />}
                >
                    Delete
                </DropdownItem>
            </Dropdown>
            <div className="relative">
                <Button
                    ref={popoverButton}
                    aria-pressed={popover}
                    onClick={() => setPopover(!popover)}
                >
                    Popover
                </Button>
                {popover && (
                    <Popover
                        anchorRef={popoverButton}
                        onClose={() => setPopover(false)}
                        className="w-64 p-panel space-y-stack"
                    >
                        <Field label="Title" htmlFor="gallery-popover">
                            <TextInput
                                id="gallery-popover"
                                defaultValue="In a popover"
                                className="w-full"
                            />
                        </Field>
                    </Popover>
                )}
            </div>

            <Modal isOpen={dialog === 'modal'} onClose={close} title="Modal">
                <div className="p-panel text-sm text-fg-muted">
                    Content of the modal
                </div>
            </Modal>
            <ConfirmDialog
                isOpen={dialog === 'confirm'}
                onConfirm={close}
                onCancel={close}
                title="Regenerate message?"
                message="Regenerating will restart the generation from scratch."
                confirmLabel="Regenerate"
                confirmVariant="primary"
            />
            <ConfirmDialog
                isOpen={dialog === 'danger'}
                onConfirm={close}
                onCancel={close}
                title="Delete space?"
                message='Are you sure you want to delete "Untitled space"?'
                confirmLabel="Delete"
            />
            {dialog === 'error' && (
                <ErrorDialog message="Deleting space failed" onClose={close} />
            )}
        </Sample>
    );
}

export function ComponentGallery() {
    const [tab, setTab] = useState('space');
    const [nav, setNav] = useState('home');
    return (
        <Section title="Components">
            <Buttons />
            <Inputs />
            <Fields />
            <Overlays />
            <Sample label="Badge">
                <Badge>Neutral</Badge>
                <Badge tone="accent">Accent</Badge>
                <Badge tone="success">Success</Badge>
                <Badge tone="warning">Warning</Badge>
                <Badge tone="danger">Danger</Badge>
                <Badge size="sm">Small</Badge>
                <Badge size="sm" tone="accent">
                    Small
                </Badge>
            </Sample>
            <Sample label="Badge with a color of the palette; source of a preset">
                {PALETTE.map((color) => (
                    <Badge key={color} color={color}>
                        Color {color}
                    </Badge>
                ))}
                {(Object.keys(sourceLabels) as PersonaSource[]).map(
                    (source) => (
                        <Badge key={source} color={sourceBadgeColors[source]}>
                            {sourceLabels[source]}
                        </Badge>
                    ),
                )}
            </Sample>
            <Sample label="PersonaDot, for different personas">
                {['writer', 'reviewer', 'mistral', 'claude', 'gpt'].map(
                    (persona) => (
                        <span
                            key={persona}
                            className="inline-flex items-center gap-1.5 text-sm"
                        >
                            <PersonaDot persona={persona} />
                            {persona}
                        </span>
                    ),
                )}
            </Sample>
            <Sample label="PrivacyBadge, RegionBadge and VendorIcon">
                {(Object.keys(PRIVACY_LEVELS) as ModelPrivacy[]).map(
                    (level) => (
                        <PrivacyBadge key={level} privacy={level} />
                    ),
                )}
                <PrivacyBadge privacy={undefined} />
                {(Object.keys(PRIVACY_LEVELS) as ModelPrivacy[]).map(
                    (level) => (
                        <PrivacyBadge key={level} privacy={level} compact />
                    ),
                )}
                <PrivacyBadge privacy={undefined} compact />
                <RegionBadge region="eu" />
                <RegionBadge region="us" />
                {VENDORS.map((vendor) => (
                    <VendorIcon key={vendor} vendor={vendor} />
                ))}
            </Sample>
            <Sample label="Callout">
                <Callout tone="danger">
                    <span className="font-medium">Error</span>
                    <span className="ml-2">Something failed</span>
                </Callout>
                <Callout tone="warning">Warning</Callout>
                <Callout tone="success">Success</Callout>
                <Callout>Neutral</Callout>
            </Sample>
            <Sample
                label="NavItem and Avatar; Card; Tabs and EmptyState"
                className="grid grid-cols-3 gap-6 items-start"
            >
                <nav className="p-2 space-y-px bg-surface-sunken border border-line rounded-container">
                    <NavItem
                        onClick={() => setNav('home')}
                        active={nav === 'home'}
                        icon={<House className="w-full h-full" />}
                    >
                        With an icon
                    </NavItem>
                    <NavItem
                        onClick={() => setNav('long')}
                        active={nav === 'long'}
                    >
                        An item with a long title that doesn't fit here
                    </NavItem>
                    <NavItem
                        onClick={() => setNav('highlighted')}
                        active={nav === 'highlighted'}
                        highlighted
                    >
                        Highlighted
                    </NavItem>
                    <NavItem onClick={() => {}} disabled>
                        Disabled
                    </NavItem>
                    <div className="flex items-center gap-3 p-2">
                        <Avatar name="Figments" />
                        <span className="text-sm font-medium">Avatar</span>
                    </div>
                </nav>
                <div className="space-y-2">
                    <Card>
                        <div className="text-sm font-semibold">Card</div>
                        <p className="text-xs text-fg-muted">On a surface</p>
                    </Card>
                    <Card interactive>
                        <div className="text-sm font-semibold">
                            Interactive card
                        </div>
                        <p className="text-xs text-fg-muted">Hover over it</p>
                    </Card>
                    <Card variant="sunken" className="text-sm">
                        Sunken card
                    </Card>
                </div>
                <div className="h-48 border border-line rounded-container overflow-hidden">
                    <Tabs
                        tabs={[
                            { id: 'space', label: 'Space' },
                            { id: 'project', label: 'Project' },
                        ]}
                        activeTab={tab}
                        onTabChange={setTab}
                    />
                    <EmptyState
                        message="EmptyState"
                        secondaryMessage={`Nothing in ${tab}`}
                    />
                </div>
            </Sample>
        </Section>
    );
}
