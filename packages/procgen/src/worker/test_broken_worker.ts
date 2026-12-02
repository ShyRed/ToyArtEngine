/**
 * A Generation Pool worker entry for tests that fails while it loads, so every worker started from
 * it crashes with an uncaught error before it answers a job.
 *
 * @module
 */

throw new Error("the test worker entry is broken");
