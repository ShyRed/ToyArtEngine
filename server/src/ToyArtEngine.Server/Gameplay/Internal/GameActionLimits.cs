namespace ToyArtEngine.Server.Gameplay.Internal;

/// <summary>
/// The per-Player rate and cooldown state of Game Actions (SEC-08): one token bucket and one
/// last-start time per action tag. Room thread only.
/// </summary>
internal sealed class GameActionLimits
{
    private readonly Dictionary<int, Bucket> _buckets = [];

    /// <summary>
    /// Checks the cooldown and the rate of one call at <paramref name="nowMs"/> and, when both allow
    /// it, takes a token and starts the cooldown.
    /// </summary>
    /// <param name="tag">The action tag.</param>
    /// <param name="options">The action's checks.</param>
    /// <param name="nowMs">The server's Unix ms.</param>
    /// <returns>Null when allowed, else <c>"cooldown"</c> or <c>"rate"</c>.</returns>
    public string? TryStart(int tag, GameActionOptions options, long nowMs)
    {
        if (!_buckets.TryGetValue(tag, out var bucket))
        {
            bucket = new Bucket { Tokens = Math.Max(options.MaxPerSecond, 0), RefilledAtMs = nowMs, LastStartMs = long.MinValue };
            _buckets[tag] = bucket;
        }

        var cooldownMs = (long)options.Cooldown.TotalMilliseconds;
        if (cooldownMs > 0 && bucket.LastStartMs != long.MinValue && nowMs - bucket.LastStartMs < cooldownMs)
        {
            return "cooldown";
        }

        if (options.MaxPerSecond > 0)
        {
            var elapsed = Math.Max(nowMs - bucket.RefilledAtMs, 0);
            bucket.Tokens = Math.Min(options.MaxPerSecond, bucket.Tokens + (elapsed * options.MaxPerSecond / 1000.0));
            bucket.RefilledAtMs = nowMs;
            if (bucket.Tokens < 1)
            {
                return "rate";
            }

            bucket.Tokens -= 1;
        }

        bucket.LastStartMs = nowMs;
        return null;
    }

    private sealed class Bucket
    {
        public double Tokens { get; set; }

        public long RefilledAtMs { get; set; }

        public long LastStartMs { get; set; }
    }
}
