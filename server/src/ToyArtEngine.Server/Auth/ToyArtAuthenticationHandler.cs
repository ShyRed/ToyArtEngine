using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Microsoft.Net.Http.Headers;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Auth;

/// <summary>
/// The <c>"ToyArt"</c> authentication scheme (§9.4): validates <c>Authorization: Bearer tae1…</c>
/// (MAC under the current or previous key, version, expiry with 30 s skew) and checks that the
/// token's Session is not revoked, one indexed lookup per request, so sign-out takes effect at once.
/// Claims: <see cref="ClaimTypes.NameIdentifier"/> = Account id, <see cref="SessionClaim"/>, one
/// <see cref="ClaimTypes.Role"/> per role. A challenge answers 401 TAE8606 with
/// <c>WWW-Authenticate: Bearer</c>; a forbid answers 403 TAE8607.
/// </summary>
internal sealed class ToyArtAuthenticationHandler(
    IOptionsMonitor<AuthenticationSchemeOptions> options,
    ILoggerFactory logger,
    UrlEncoder encoder,
    AccessTokens accessTokens,
    RefreshTokenRepository sessions,
    TimeProvider time)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    /// <summary>The scheme name.</summary>
    public const string SchemeName = "ToyArt";

    /// <summary>The claim type of the Session id.</summary>
    public const string SessionClaim = "sid";

    private const string BearerPrefix = "Bearer ";

    /// <inheritdoc/>
    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        var header = Request.Headers.Authorization.ToString();
        if (!header.StartsWith(BearerPrefix, StringComparison.OrdinalIgnoreCase))
        {
            return AuthenticateResult.NoResult();
        }

        var claims = accessTokens.Validate(header[BearerPrefix.Length..].Trim(), time.GetUtcNow());
        if (claims is null)
        {
            return AuthenticateResult.Fail("The access token is invalid or expired.");
        }

        var session = await sessions.FindSessionAsync(claims.SessionId, Context.RequestAborted).ConfigureAwait(false);
        if (session is null || session.RevokedAt is not null || session.AccountId != claims.AccountId)
        {
            return AuthenticateResult.Fail("The access token's Session was revoked.");
        }

        var identity = new ClaimsIdentity(SchemeName, ClaimTypes.NameIdentifier, ClaimTypes.Role);
        identity.AddClaim(new Claim(ClaimTypes.NameIdentifier, claims.AccountId));
        identity.AddClaim(new Claim(SessionClaim, claims.SessionId));
        foreach (var role in claims.Roles)
        {
            identity.AddClaim(new Claim(ClaimTypes.Role, role));
        }

        return AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), SchemeName));
    }

    /// <inheritdoc/>
    protected override Task HandleChallengeAsync(AuthenticationProperties properties)
    {
        Response.Headers[HeaderNames.WWWAuthenticate] = "Bearer";
        return ProblemResults.WriteAsync(Context, ServerErrors.NotAuthenticated());
    }

    /// <inheritdoc/>
    protected override Task HandleForbiddenAsync(AuthenticationProperties properties) =>
        ProblemResults.WriteAsync(Context, ServerErrors.Forbidden("required"));
}
