namespace ToyArtEngine.Server.Auth;

/// <summary>
/// An optional breached-password list for the password policy (§9.2). None is registered by default;
/// a Game registers one in DI when it wants the check.
/// </summary>
public interface IBreachedPasswordCheck
{
    /// <summary>True when the password is known from a breach and must not be used.</summary>
    /// <param name="password">The candidate password.</param>
    /// <param name="cancellationToken">Aborts the check.</param>
    /// <returns>Whether the password is breached.</returns>
    ValueTask<bool> IsBreachedAsync(string password, CancellationToken cancellationToken);
}
