namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// A per-member token bucket of bytes with a one-second burst (ADR 0091): refilled at a rate, charged
/// per send, and allowed to run negative so later refills pay the debt. Owned by the Room's tick loop.
/// </summary>
internal class TokenBucket
{
    private long _lastRefillMs = long.MinValue;

    /// <summary>Bytes the member may still be sent (negative after a send past zero).</summary>
    public double Tokens { get; private set; }

    /// <summary>Adds the tokens earned since the last refill, up to one second's worth (the first call fills the bucket).</summary>
    /// <param name="nowMs">The server time.</param>
    /// <param name="bytesPerSecond">The rate.</param>
    public void Refill(long nowMs, int bytesPerSecond)
    {
        if (_lastRefillMs == long.MinValue)
        {
            Tokens = bytesPerSecond;
        }
        else if (nowMs > _lastRefillMs)
        {
            Tokens = Math.Min(bytesPerSecond, Tokens + ((nowMs - _lastRefillMs) * (double)bytesPerSecond / 1000));
        }

        _lastRefillMs = Math.Max(_lastRefillMs, nowMs);
    }

    /// <summary>Charges <paramref name="bytes"/> (may go negative).</summary>
    /// <param name="bytes">The bytes sent.</param>
    public void Spend(int bytes) => Tokens -= bytes;
}
