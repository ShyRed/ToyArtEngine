namespace ToyArtEngine.Server.Gameplay.Internal.WorldEdits;

/// <summary>
/// The per-Account edit quota of a Room (M13 contract §13.2, SEC-18): a token bucket of
/// <c>OpenWorld:EditsPerSecond</c> tokens per second with a burst equal to the rate; 0 means
/// unlimited. Room thread only; time is the Room's Tick time in ms.
/// </summary>
/// <param name="editsPerSecond">The rate (0 = unlimited).</param>
internal sealed class EditQuota(int editsPerSecond)
{
    private readonly Dictionary<string, (double Tokens, long AtMs)> _buckets = new(StringComparer.Ordinal);

    /// <summary>Takes one token of <paramref name="accountId"/>'s bucket.</summary>
    /// <param name="accountId">The Account.</param>
    /// <param name="nowMs">The current time in ms.</param>
    /// <returns>False when the bucket is empty (TAE8952).</returns>
    public bool TryTake(string accountId, long nowMs)
    {
        if (editsPerSecond <= 0)
        {
            return true;
        }

        var (tokens, atMs) = _buckets.TryGetValue(accountId, out var bucket) ? bucket : (editsPerSecond, nowMs);
        tokens = Math.Min(editsPerSecond, tokens + (Math.Max(0, nowMs - atMs) * editsPerSecond / 1000.0));
        if (tokens < 1)
        {
            _buckets[accountId] = (tokens, nowMs);
            return false;
        }

        _buckets[accountId] = (tokens - 1, nowMs);
        return true;
    }

    /// <summary>Forgets buckets that are full again (they would answer as a new bucket does).</summary>
    /// <param name="nowMs">The current time in ms.</param>
    public void Trim(long nowMs)
    {
        if (editsPerSecond <= 0 || _buckets.Count == 0)
        {
            return;
        }

        foreach (var (account, (tokens, atMs)) in _buckets.ToList())
        {
            if (tokens + ((nowMs - atMs) * editsPerSecond / 1000.0) >= editsPerSecond)
            {
                _buckets.Remove(account);
            }
        }
    }
}
