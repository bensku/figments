import '../index.css';
import { createRoot } from 'react-dom/client';
import { SegmentedControl } from '@/components/ui/segmented-control';
import {
    DENSITIES,
    setDensity,
    setThemeChoice,
    THEMES,
    useDensity,
    useThemeChoice,
    watchAppearance,
} from '@/theme/appearance';
import { ComponentGallery } from './components';
import { ContentGallery } from './content';
import { TokenGallery } from './tokens';

/**
 * Shows design tokens, shared components and message content in one page,
 * for seeing how themes and densities change them. This is a development
 * tool; it is not a part of the app.
 */
function Gallery() {
    const theme = useThemeChoice();
    const density = useDensity();
    return (
        <div className="min-h-screen bg-surface text-fg">
            <header className="sticky top-0 z-30 flex flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3 bg-surface-sunken border-b border-line">
                <h1 className="mr-auto text-sm font-semibold">Gallery</h1>
                <SegmentedControl
                    name="gallery-theme"
                    aria-label="Theme"
                    value={theme}
                    onChange={setThemeChoice}
                    options={[
                        { value: 'system', label: 'System' },
                        ...THEMES.map((t) => ({ value: t.id, label: t.label })),
                    ]}
                />
                <SegmentedControl
                    name="gallery-density"
                    aria-label="Density"
                    value={density}
                    onChange={setDensity}
                    options={DENSITIES.map((d) => ({
                        value: d.id,
                        label: d.label,
                    }))}
                />
            </header>
            <main className="max-w-6xl mx-auto px-6 py-8 space-y-12">
                <TokenGallery />
                <ComponentGallery />
                <ContentGallery />
            </main>
        </div>
    );
}

watchAppearance();
const container = document.getElementById('root');
if (!container) {
    throw new Error('Root element not found');
}
createRoot(container).render(<Gallery />);
