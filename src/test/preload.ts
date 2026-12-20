/**
 * Runs before all tests. Configuration and blob storage are chosen when their
 * modules are first imported, so they are set up here: tests get a config of
 * their own, and their data goes to a temporary directory, never to real
 * storage.
 */
import { afterAll } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'figments-test-'));
const configPath = join(dir, 'figments.toml');

// Demo auth lets tests act as any number of users, with cookies
// No models are discovered, so nothing is sent over network
writeFileSync(
    configPath,
    `personas = []

[auth]
type = "demo"

[summarizer]
model = "none:none"

[choices]
enabled = false
model = "none:none"
`,
);

process.env.FIGMENTS_CONFIG_PATH = configPath;
process.env.FIGMENTS_DATA_DIR = join(dir, 'data');
process.env.FIGMENTS_DEMO_TOKEN = 'test-demo-token';

// In preload, this runs once after all test files
afterAll(() => rmSync(dir, { recursive: true, force: true }));
