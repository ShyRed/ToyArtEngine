namespace ToyArtEngine.Server.Accounts;

/// <summary>An Account in HTTP answers (§9.7).</summary>
/// <param name="Id">The Account id.</param>
/// <param name="DisplayName">The display name.</param>
/// <param name="Username">The username; null for guests (always written).</param>
/// <param name="Guest">True for a Guest Account.</param>
/// <param name="Roles">Sorted roles.</param>
/// <param name="CreatedAt">Creation time (ISO 8601 UTC).</param>
/// <param name="LastSeenAt">Last sign-in or refresh (ISO 8601 UTC).</param>
internal sealed record AccountDto(
    string Id,
    string DisplayName,
    string? Username,
    bool Guest,
    IReadOnlyList<string> Roles,
    DateTimeOffset CreatedAt,
    DateTimeOffset LastSeenAt)
{
    /// <summary>The DTO of an Account.</summary>
    /// <param name="account">The Account.</param>
    /// <returns>The DTO.</returns>
    public static AccountDto From(AccountInfo account)
    {
        ArgumentNullException.ThrowIfNull(account);
        return new(account.Id, account.DisplayName, account.Username, account.Guest, account.Roles, account.CreatedAt, account.LastSeenAt);
    }
}

/// <summary>Body of <c>PATCH /api/account</c>.</summary>
/// <param name="DisplayName">The new display name.</param>
internal sealed record UpdateAccountRequest(string? DisplayName);

/// <summary>Body of <c>PUT /api/admin/accounts/{accountId}/roles</c>.</summary>
/// <param name="Roles">Subset of "editor" and "admin"; "player" is implied.</param>
internal sealed record SetRolesRequest(IReadOnlyList<string>? Roles);

/// <summary>Body of <c>PUT /api/admin/projects/{projectId}/members/{accountId}</c>.</summary>
/// <param name="Role">"editor" or "viewer".</param>
internal sealed record SetMemberRequest(string? Role);
