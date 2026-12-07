using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Accounts;
using ToyArtEngine.Server.Audit;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Auth;

/// <summary>
/// Starts and continues Sessions (§9.4): a sign-in creates a Session with its first refresh token
/// (set as the cookie) and answers a <see cref="SessionResponse"/> with a fresh access token.
/// Providers never see tokens; every route that signs someone in goes through here.
/// </summary>
internal sealed class AuthSessions(
    AccountRepository accounts,
    RefreshTokenRepository sessions,
    AccessTokens accessTokens,
    RefreshTokens refreshTokens,
    IOptions<ToyArtOptions> options,
    TimeProvider time,
    AuditLog audit)
{
    /// <summary>
    /// Records a sign-in of an existing Account: resets the failure counter, updates
    /// <c>last_seen_at</c> and grants <c>admin</c> to usernames listed in <c>Auth:Admins</c>.
    /// </summary>
    /// <param name="account">The Account that signed in.</param>
    /// <param name="cancellationToken">Aborts the update.</param>
    /// <returns>The Account as stored afterwards.</returns>
    public async Task<AccountRecord> RecordSignInAsync(AccountRecord account, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(account);
        var now = time.GetUtcNow();
        await accounts.RecordSignInAsync(account.Id, now, cancellationToken).ConfigureAwait(false);
        var admins = options.Value.Auth.Admins;
        if (account.Username is { } username && !account.Roles.Contains(AccountRules.AdminRole) &&
            admins.Exists(admin => string.Equals(admin, username, StringComparison.OrdinalIgnoreCase)))
        {
            var roles = AccountRules.WithPlayer(account.Roles.Append(AccountRules.AdminRole));
            if (await accounts.SetRolesAsync(account.Id, roles, cancellationToken).ConfigureAwait(false))
            {
                // Granted by configuration, not by a person: the actor is the system (M17 §9.2).
                var details = new JsonObject { ["roles"] = AuditDetails.Strings(roles) };
                await audit.RecordAsync(null, AuditActions.AccountRolesBootstrap, account.Id, details, CancellationToken.None).ConfigureAwait(false);
            }
        }

        return await accounts.FindByIdAsync(account.Id, cancellationToken).ConfigureAwait(false) ?? account;
    }

    /// <summary>Creates a Session for <paramref name="account"/>, sets the refresh cookie and builds the answer.</summary>
    /// <param name="context">The current request (receives the cookie).</param>
    /// <param name="account">The signed-in Account.</param>
    /// <param name="cancellationToken">Aborts the insert.</param>
    /// <param name="persistent">
    /// False (tab-scoped guests, M09 §12): the Session's first refresh token is never handed out and no
    /// cookie is set, so the Session lives exactly as long as its Access Token; the Session row still
    /// exists, so sign-out and revocation checks work as for any other token.
    /// </param>
    /// <returns>The answer body.</returns>
    public async Task<SessionResponse> StartAsync(HttpContext context, AccountRecord account, CancellationToken cancellationToken, bool persistent = true)
    {
        ArgumentNullException.ThrowIfNull(context);
        ArgumentNullException.ThrowIfNull(account);
        var now = time.GetUtcNow();
        var session = new SessionRecord(Guid.CreateVersion7().ToString("D"), account.Id, now, null);
        var token = RefreshTokens.NewToken();
        var record = new RefreshTokenRecord(RefreshTokens.Hash(token), session.Id, now, now + options.Value.Auth.RefreshTokenLifetime, null);
        await sessions.CreateSessionAsync(session, record, cancellationToken).ConfigureAwait(false);
        if (persistent)
        {
            refreshTokens.Write(context, token);
        }

        return Respond(account, session.Id, now);
    }

    /// <summary>The answer of a sign-in or refresh: a new access token of <paramref name="sessionId"/>.</summary>
    /// <param name="account">The Account (its current roles go into the token).</param>
    /// <param name="sessionId">The Session.</param>
    /// <param name="now">Issue time.</param>
    /// <returns>The answer body.</returns>
    public SessionResponse Respond(AccountRecord account, string sessionId, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(account);
        var lifetime = options.Value.Auth.AccessTokenLifetime;
        var accessToken = accessTokens.Issue(account.Id, sessionId, account.Roles, now, lifetime);
        return new SessionResponse(accessToken, (int)lifetime.TotalSeconds, AccountRules.ToDto(account));
    }
}
