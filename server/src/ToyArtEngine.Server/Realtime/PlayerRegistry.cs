using System.Buffers.Text;
using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.Realtime;

/// <summary>
/// The Players of this process and their Resume Tokens (M09 contract §9.3, ADR 0069). Player ids are
/// per process from 1. A Resume Token is 32 random bytes in base64url, stored only as its SHA-256,
/// single use and rotated on every <c>Welcome</c>; it resumes a Player whose grace window has not
/// ended. Tokens are never logged.
/// </summary>
internal sealed class PlayerRegistry(IOptions<ToyArtOptions> options, TimeProvider time)
{
    private readonly ConcurrentDictionary<string, Player> _byTokenHash = new(StringComparer.Ordinal);
    private readonly Lock _gate = new();
    private int _lastPlayerId;
    private long _lastSweepMs;

    /// <summary>How many Players can still be resumed (tests and diagnostics).</summary>
    public int Count => _byTokenHash.Count;

    /// <summary>A new Player of an authenticated Account.</summary>
    /// <param name="accountId">The Account id.</param>
    /// <param name="displayName">The Account's display name.</param>
    /// <returns>The Player, attached to nothing yet.</returns>
    public Player Create(string accountId, string displayName)
    {
        SweepExpired();
        return new Player(Interlocked.Increment(ref _lastPlayerId), accountId, displayName);
    }

    /// <summary>A new guest seat of <paramref name="primary"/> (M20 §11.3): its own Player id, no Resume Token of its own.</summary>
    /// <param name="primary">The primary Player of the connection.</param>
    /// <param name="seat">The Local Player slot, 1–3.</param>
    /// <returns>The guest seat.</returns>
    public Player CreateGuest(Player primary, int seat)
    {
        ArgumentNullException.ThrowIfNull(primary);
        return new Player(Interlocked.Increment(ref _lastPlayerId), primary, seat);
    }

    /// <summary>Rotates the Player's Resume Token: the old one stops working, the new one is returned once.</summary>
    /// <param name="player">The Player that receives a <c>Welcome</c>.</param>
    /// <returns>The new token (base64url, 43 characters).</returns>
    public string IssueResumeToken(Player player)
    {
        ArgumentNullException.ThrowIfNull(player);
        var token = Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(32));
        var hash = Hash(token);
        lock (_gate)
        {
            if (player.ResumeTokenHash is { } old)
            {
                _byTokenHash.TryRemove(old, out _);
            }

            player.ResumeTokenHash = hash;
            _byTokenHash[hash] = player;
        }

        return token;
    }

    /// <summary>The Player a Resume Token names, when it is live and inside its grace window; the token is used up either way.</summary>
    /// <param name="token">The token from <c>Hello.resumeToken</c>.</param>
    /// <returns>The Player, or null.</returns>
    public Player? TryResume(string token)
    {
        ArgumentNullException.ThrowIfNull(token);
        var hash = Hash(token);
        Player? player;
        lock (_gate)
        {
            if (!_byTokenHash.TryRemove(hash, out player))
            {
                return null;
            }

            player.ResumeTokenHash = null;
        }

        return IsResumable(player, time.GetUtcNow().ToUnixTimeMilliseconds()) ? player : null;
    }

    /// <summary>True while <paramref name="player"/> can come back: not expired and attached, or detached for less than the grace window.</summary>
    private bool IsResumable(Player player, long nowMs) =>
        !player.IsExpired &&
        (player.Client is not null || nowMs - player.DetachedAtMs < (long)options.Value.Realtime.ResumeGrace.TotalMilliseconds);

    /// <summary>Drops the tokens of Players that can no longer resume (at most once per second).</summary>
    private void SweepExpired()
    {
        var now = time.GetUtcNow().ToUnixTimeMilliseconds();
        if (now - Interlocked.Read(ref _lastSweepMs) < 1000)
        {
            return;
        }

        Interlocked.Exchange(ref _lastSweepMs, now);
        foreach (var (hash, player) in _byTokenHash)
        {
            if (!IsResumable(player, now))
            {
                _byTokenHash.TryRemove(hash, out _);
            }
        }
    }

    private static string Hash(string token) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
}
