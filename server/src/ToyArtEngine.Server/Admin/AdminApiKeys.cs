using System.Security.Cryptography;
using System.Text;
using System.Threading.RateLimiting;
using Microsoft.Extensions.Options;

namespace ToyArtEngine.Server.Admin;

/// <summary>
/// The configured Admin API Keys (<c>ToyArt:Admin:ApiKeys</c>, ADR 0112), kept only as SHA-256
/// hashes. A presented key is hashed and compared with every configured hash in constant time, so
/// neither the match nor its position leaks through timing. Key values are never logged (I2).
/// </summary>
internal sealed class AdminApiKeys
{
    private readonly (string Name, byte[] Hash)[] _keys;

    /// <summary>Hashes the configured keys.</summary>
    /// <param name="options">The engine options.</param>
    public AdminApiKeys(IOptions<ToyArtOptions> options)
    {
        ArgumentNullException.ThrowIfNull(options);
        _keys = [.. options.Value.Admin.ApiKeys.Select(key => (key.Name, Hash(key.Key)))];
    }

    /// <summary>The name of the key that equals <paramref name="presented"/>, or null.</summary>
    /// <param name="presented">The value of the <c>X-ToyArt-Admin-Key</c> header.</param>
    /// <returns>The key's name, or null when no key matches.</returns>
    public string? Match(string presented)
    {
        ArgumentNullException.ThrowIfNull(presented);
        var hash = Hash(presented);
        string? match = null;
        foreach (var (name, expected) in _keys)
        {
            if (CryptographicOperations.FixedTimeEquals(hash, expected) && match is null)
            {
                match = name;
            }
        }

        return match;
    }

    private static byte[] Hash(string key) => SHA256.HashData(Encoding.UTF8.GetBytes(key));
}

/// <summary>
/// Counts rejected Admin API Keys per client IP against <c>RateLimits:AuthPerIpPerMinute</c> (M17
/// §7.1): once an IP used up its window with wrong keys, every request of it that carries the header
/// answers 429 TAE8502 until the window ends, so keys cannot be guessed at speed.
/// </summary>
internal sealed class AdminKeyThrottle : IDisposable
{
    /// <summary>The fixed window.</summary>
    public static readonly TimeSpan Window = TimeSpan.FromMinutes(1);

    private readonly PartitionedRateLimiter<string> _limiter;

    /// <summary>Creates the limiter from the options.</summary>
    /// <param name="options">The engine options.</param>
    public AdminKeyThrottle(IOptions<ToyArtOptions> options)
    {
        ArgumentNullException.ThrowIfNull(options);
        var permits = options.Value.RateLimits.AuthPerIpPerMinute;
        _limiter = PartitionedRateLimiter.Create<string, string>(ip => RateLimitPartition.GetFixedWindowLimiter(ip, _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = permits,
            Window = Window,
            QueueLimit = 0,
            AutoReplenishment = true,
        }));
    }

    /// <summary>True when <paramref name="ip"/> has no attempts left in this window.</summary>
    /// <param name="ip">The client IP.</param>
    /// <returns>True when its key attempts are refused.</returns>
    public bool IsLimited(string ip) => _limiter.GetStatistics(ip) is { CurrentAvailablePermits: <= 0 };

    /// <summary>Counts one rejected key of <paramref name="ip"/>.</summary>
    /// <param name="ip">The client IP.</param>
    public void CountRejection(string ip)
    {
        using var lease = _limiter.AttemptAcquire(ip);
    }

    /// <inheritdoc/>
    public void Dispose() => _limiter.Dispose();
}
