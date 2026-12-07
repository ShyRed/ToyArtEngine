using System.Globalization;
using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Accounts;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;
using ToyArtEngine.Server.Security;

namespace ToyArtEngine.Server.Admin;

/// <summary>
/// The <c>ToyArtAdminKey</c> authentication scheme of the admin policy (M17 contract §7.1, ADR 0112).
/// On <c>/api/admin/*</c>, a request with <c>X-ToyArt-Admin-Key</c> matching a configured key gets a
/// principal with role <c>admin</c> named <c>key:&lt;Name&gt;</c> (the key wins over a bearer token);
/// a header that matches no key answers 401 TAE8511 and counts toward <c>AuthPerIpPerMinute</c>.
/// Without the header (or on any other path) it forwards to the <c>ToyArt</c> bearer scheme, so admin
/// Accounts sign in as before.
/// </summary>
internal sealed class AdminApiKeyHandler(
    IOptionsMonitor<AuthenticationSchemeOptions> options,
    ILoggerFactory logger,
    UrlEncoder encoder,
    AdminApiKeys keys,
    AdminKeyThrottle throttle)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    /// <summary>The scheme name.</summary>
    public const string SchemeName = "ToyArtAdminKey";

    /// <summary>The header that carries an Admin API Key.</summary>
    public const string HeaderName = "X-ToyArt-Admin-Key";

    /// <summary>The principal name prefix of a key (<c>key:&lt;Name&gt;</c>), also the audit actor.</summary>
    public const string KeyActorPrefix = "key:";

    private const string RejectionItem = "toyart:admin-key-rejection";

    /// <inheritdoc/>
    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        if (!IsAdminPath(Request.Path) || !Request.Headers.TryGetValue(HeaderName, out var header))
        {
            return await Context.AuthenticateAsync(ToyArtAuthenticationHandler.SchemeName).ConfigureAwait(false);
        }

        var ip = Context.Connection.RemoteIpAddress?.ToString() ?? "unknown";
        if (throttle.IsLimited(ip))
        {
            Context.Items[RejectionItem] = Rejection.RateLimited;
            return AuthenticateResult.Fail("Too many rejected Admin API Keys from this address.");
        }

        if (keys.Match(header.ToString()) is not { } name)
        {
            throttle.CountRejection(ip);
            Context.Items[RejectionItem] = Rejection.UnknownKey;
            return AuthenticateResult.Fail("The Admin API Key matches no configured key.");
        }

        var identity = new ClaimsIdentity(SchemeName, ClaimTypes.Name, ClaimTypes.Role);
        identity.AddClaim(new Claim(ClaimTypes.Name, KeyActorPrefix + name));
        identity.AddClaim(new Claim(ClaimTypes.Role, AccountRules.AdminRole));
        return AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), SchemeName));
    }

    /// <inheritdoc/>
    protected override Task HandleChallengeAsync(AuthenticationProperties properties)
    {
        switch (Context.Items[RejectionItem])
        {
            case Rejection.UnknownKey:
                return ProblemResults.WriteAsync(Context, ServerErrors.AdminApiKeyRejected());
            case Rejection.RateLimited:
                var seconds = (int)AdminKeyThrottle.Window.TotalSeconds;
                Response.Headers.RetryAfter = seconds.ToString(CultureInfo.InvariantCulture);
                return ProblemResults.WriteAsync(Context, ServerErrors.RateLimited(RateLimitSetup.AuthPolicy, seconds), retryAfterSeconds: seconds);
            default:
                return Context.ChallengeAsync(ToyArtAuthenticationHandler.SchemeName, properties);
        }
    }

    /// <inheritdoc/>
    protected override Task HandleForbiddenAsync(AuthenticationProperties properties) =>
        Context.ForbidAsync(ToyArtAuthenticationHandler.SchemeName, properties);

    private static bool IsAdminPath(PathString path) => path.StartsWithSegments(AdminRouteGroup.Prefix, StringComparison.OrdinalIgnoreCase);

    /// <summary>Why a key was refused.</summary>
    private enum Rejection
    {
        UnknownKey,
        RateLimited,
    }
}
