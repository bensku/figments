import { CONFIG } from '@/config';
import { registerTool } from '../api';
import { extractTool } from './extract';
import { ocrProvider } from './providers';

// Tools for reading documents. See skills/documents.
// Only available if an OCR provider has been configured.

if (CONFIG.tools.extract) {
    registerTool(extractTool(ocrProvider(CONFIG.tools.extract)));
}
