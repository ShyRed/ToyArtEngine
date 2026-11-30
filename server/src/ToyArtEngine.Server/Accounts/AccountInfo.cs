namespace ToyArtEngine.Server.Accounts;

/// <summary>An Account as Game code sees it (read-only, §4.3).</summary>
/// <param name="Id">The Account id (UUIDv7, lower-case).</param>
/// <param name="DisplayName">The display name.</param>
/// <param name="Username">The lower-case username; null for Guest Accounts.</param>
/// <param name="Guest">True for a Guest Account.</param>
/// <param name="Roles">Sorted roles: "player" always, "editor" and "admin" when granted.</param>
/// <param name="CreatedAt">When the Account was created.</param>
/// <param name="LastSeenAt">The last sign-in or refresh.</param>
public sealed record AccountInfo(
    string Id,
    string DisplayName,
    string? Username,
    bool Guest,
    IReadOnlyList<string> Roles,
    DateTimeOffset CreatedAt,
    DateTimeOffset LastSeenAt);

/// <summary>Read-only Account lookup for Game code (a DI singleton).</summary>
public interface IAccountDirectory
{
    /// <summary>The Account with this id, or null.</summary>
    /// <param name="accountId">The Account id.</param>
    /// <param name="cancellationToken">Aborts the lookup.</param>
    /// <returns>The Account, or null when there is none.</returns>
    ValueTask<AccountInfo?> FindAsync(string accountId, CancellationToken cancellationToken);
}
