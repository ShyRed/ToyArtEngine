using Microsoft.Extensions.Options;

namespace ToyArtEngine.Server.Auth;

/// <summary>
/// Per-Account login throttling (§9.5, SEC-02). Each failed password sign-in increments the
/// counter; from <c>LockoutThreshold</c> (5) failures on, the Account is locked for
/// <c>min(LockoutBase · 2^(failures − threshold), LockoutMax)</c> (30 s, 60 s, 120 s … 15 min).
/// While locked, sign-in answers TAE8602 without checking the password; success resets the counter.
/// </summary>
internal sealed class LoginThrottle(IOptions<ToyArtOptions> options)
{
    /// <summary>The lockout end after a failure, or null when the Account stays unlocked.</summary>
    /// <param name="failedLogins">The failure count including this failure.</param>
    /// <param name="now">The time of the failure.</param>
    /// <returns>When the lockout ends, or null.</returns>
    public DateTimeOffset? LockedUntilAfterFailure(int failedLogins, DateTimeOffset now) =>
        LockoutDuration(failedLogins) is { } duration ? now + duration : null;

    /// <summary>The lockout after <paramref name="failedLogins"/> consecutive failures, or null below the threshold.</summary>
    /// <param name="failedLogins">The failure count.</param>
    /// <returns>The lockout duration.</returns>
    public TimeSpan? LockoutDuration(int failedLogins)
    {
        var auth = options.Value.Auth;
        if (failedLogins < auth.LockoutThreshold)
        {
            return null;
        }

        // Cap the exponent so the shift never overflows; LockoutMax bounds the result anyway.
        var exponent = Math.Min(failedLogins - auth.LockoutThreshold, 30);
        var ticks = auth.LockoutBase.Ticks * (double)(1L << exponent);
        return ticks >= auth.LockoutMax.Ticks ? auth.LockoutMax : TimeSpan.FromTicks((long)ticks);
    }

    /// <summary>Whole seconds until a lockout ends (at least 1), or null when not locked.</summary>
    /// <param name="lockedUntil">The stored lockout end.</param>
    /// <param name="now">The current time.</param>
    /// <returns>The Retry-After seconds.</returns>
    public static int? RetryAfterSeconds(DateTimeOffset? lockedUntil, DateTimeOffset now)
    {
        if (lockedUntil is not { } until || until <= now)
        {
            return null;
        }

        return Math.Max(1, (int)Math.Ceiling((until - now).TotalSeconds));
    }
}
