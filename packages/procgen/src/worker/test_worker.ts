/**
 * A Generation Pool worker entry for tests: the shipped Generators plus the fake test Generators.
 *
 * @module
 */

import { TEST_GENERATORS } from "../recipes/test_recipes.ts";
import { serveGenerationWorker } from "./generation_worker.ts";

serveGenerationWorker({ generators: TEST_GENERATORS });
