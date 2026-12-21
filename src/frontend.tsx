import { createRoot } from 'react-dom/client';
import { Router } from 'wouter';
import { App } from './App';
import { DemoGate } from './components/demo-gate';
import { watchAppearance } from './theme/appearance';

function start() {
    watchAppearance();
    const container = document.getElementById('root');
    if (!container) {
        throw new Error('Root element not found');
    }
    const root = createRoot(container);
    root.render(
        <Router>
            <DemoGate>
                <App />
            </DemoGate>
        </Router>,
    );
}

if (window.top !== window.self) {
    // Clickjacking protection!
    document.body.textContent = 'Figments cannot be shown inside a frame.';
} else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
} else {
    start();
}
