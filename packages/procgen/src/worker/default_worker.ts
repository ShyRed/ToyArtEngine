/**
 * The default Generation Pool worker entry (M11 contract §7): the shipped Generators only. Vite
 * emits it as a worker chunk; Deno runs it as is.
 *
 * @module
 */

import { serveGenerationWorker } from "./generation_worker.ts";

serveGenerationWorker();
