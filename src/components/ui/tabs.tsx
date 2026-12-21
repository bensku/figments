interface Tab {
    id: string;
    label: string;
}

interface TabsProps {
    tabs: Tab[];
    activeTab: string;
    onTabChange: (tabId: string) => void;
}

export function Tabs({ tabs, activeTab, onTabChange }: TabsProps) {
    return (
        <div className="flex border-b border-line">
            {tabs.map((tab) => (
                <button
                    key={tab.id}
                    type="button"
                    onClick={() => onTabChange(tab.id)}
                    className={`
                        relative px-control-x py-2 text-sm font-medium transition-colors
                        focus-visible:focus-ring-field
                        ${
                            activeTab === tab.id
                                ? 'text-accent-fg'
                                : 'text-fg-muted hover:text-fg'
                        }
                    `}
                >
                    {tab.label}
                    {activeTab === tab.id && (
                        <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent-fg" />
                    )}
                </button>
            ))}
        </div>
    );
}
