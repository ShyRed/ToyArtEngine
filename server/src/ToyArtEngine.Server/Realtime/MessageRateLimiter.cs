namespace ToyArtEngine.Server.Realtime;

/// <summary>
/// The per-connection token bucket of M09 contract §9.2: <c>rate</c> tokens per second, a burst of
/// twice that. A message without a token is dropped. The connection counts as "over the limit" from
/// its first dropped message until the bucket is at least half full again; over the limit for
/// <see cref="DisconnectAfterMs"/> straight means the client keeps sending too fast, and it is
/// disconnected (TAE8913). Not thread-safe: one connection's receive loop owns it.
/// </summary>
internal sealed class MessageRateLimiter
{
    /// <summary>How long a connection may stay over the limit before it is disconnected.</summary>
    public const long DisconnectAfterMs = 2000;

    private readonly double _ratePerMs;
    private readonly double _burst;
    private double _tokens;
    private long _lastMs;
    private long? _overSinceMs;

    /// <summary>Creates a full bucket.</summary>
    /// <param name="messagesPerSecond">The sustained rate.</param>
    /// <param name="nowMs">Monotonic ms now.</param>
    public MessageRateLimiter(int messagesPerSecond, long nowMs)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(messagesPerSecond);
        _ratePerMs = messagesPerSecond / 1000.0;
        _burst = messagesPerSecond * 2.0;
        _tokens = _burst;
        _lastMs = nowMs;
    }

    /// <summary>Takes a token for one message.</summary>
    /// <param name="nowMs">Monotonic ms now.</param>
    /// <returns>True when the message may be handled; false when it must be dropped.</returns>
    public bool TryTake(long nowMs)
    {
        _tokens = Math.Min(_burst, _tokens + (Math.Max(0, nowMs - _lastMs) * _ratePerMs));
        _lastMs = nowMs;
        if (_tokens >= 1)
        {
            _tokens -= 1;
            if (_tokens >= _burst / 2)
            {
                _overSinceMs = null;
            }

            return true;
        }

        _overSinceMs ??= nowMs;
        return false;
    }

    /// <summary>True when the connection has been over the limit for <see cref="DisconnectAfterMs"/>.</summary>
    /// <param name="nowMs">Monotonic ms now.</param>
    /// <returns>Whether to disconnect.</returns>
    public bool ShouldDisconnect(long nowMs) => _overSinceMs is { } since && nowMs - since >= DisconnectAfterMs;
}
