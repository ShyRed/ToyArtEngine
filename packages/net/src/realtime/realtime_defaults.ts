/**
 * Defaults of the realtime client that `@toyart/net` exports without its implementation (M24
 * §5.2: the implementation is `@toyart/net/realtime`, so the eager entry must not import it).
 *
 * @module
 */

/** TUNED: a Game Action without a result after this long rejects with TAE8113 (M10 §8.1). */
export const DEFAULT_GAME_ACTION_TIMEOUT_MS = 15_000;
