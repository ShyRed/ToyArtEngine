/**
 * The lazy automation entry (PERF-21, M24 §5.1, ADR 0135): the only way eager engine code reaches
 * `createAutomation` and the `automation_*.ts` modules. Games load it through `import()` from
 * `game.loadAutomation()`, so a production build without automation never fetches it.
 *
 * Internal module.
 *
 * @module
 */

export { createAutomation } from "../automation.ts";
