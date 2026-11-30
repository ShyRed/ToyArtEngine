using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Auth;

/// <summary>
/// <c>POST /api/auth/login</c>, <c>/refresh</c> and <c>/logout</c> (§9.4, §9.7). Refresh and logout
/// require <c>X-ToyArt-Csrf: 1</c> (403 TAE8613) and use only the <c>toyart_refresh</c> cookie.
/// </summary>
internal static class SignInEndpoints
{
    /// <summary>Signs in through a provider (default "password") and starts a Session.</summary>
    /// <param name="context">The current request.</param>
    /// <returns>The answer.</returns>
    public static async Task LoginAsync(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        var services = context.RequestServices;
        var cancellationToken = context.RequestAborted;
        var body = await ReadBodyAsync(context.Request).ConfigureAwait(false);
        var providerName = body.TryGetProperty("provider", out var name) && name.ValueKind == JsonValueKind.String
            ? name.GetString()!
            : PasswordAuthProvider.ProviderName;
        var registry = services.GetRequiredService<AuthProviderRegistry>();
        var provider = registry.Find(providerName);
        if (provider is null)
        {
            await ProblemResults.WriteAsync(context, ServerErrors.UnknownAuthProvider(providerName, registry.Names)).ConfigureAwait(false);
            return;
        }

        var request = new AuthProviderRequest(body, context.Connection.RemoteIpAddress, services.GetRequiredService<IAccountLinks>());
        var (result, retryAfter) = provider is PasswordAuthProvider password
            ? await password.SignInWithDetailsAsync(request, cancellationToken).ConfigureAwait(false)
            : new PasswordSignIn(await provider.SignInAsync(request, cancellationToken).ConfigureAwait(false), null);

        var metrics = services.GetRequiredService<ToyArtMetrics>();
        var logger = Logger(services);
        var account = result.AccountId is { } accountId
            ? await services.GetRequiredService<AccountRepository>().FindByIdAsync(accountId, cancellationToken).ConfigureAwait(false)
            : null;
        if (account is null)
        {
            var code = result.ErrorCode ?? ToyArtErrorCodes.InvalidCredentials;
            var locked = code == ToyArtErrorCodes.AccountLocked;
            metrics.RecordSignIn(provider.Name, locked ? AuthMetrics.Locked : AuthMetrics.Failure);
            AuthLog.SignInFailed(logger, code, provider.Name);
            await ProblemResults.WriteAsync(context, ErrorOf(code, retryAfter), retryAfterSeconds: locked ? retryAfter ?? 1 : null)
                .ConfigureAwait(false);
            return;
        }

        var sessions = services.GetRequiredService<AuthSessions>();
        account = await sessions.RecordSignInAsync(account, cancellationToken).ConfigureAwait(false);
        var session = await sessions.StartAsync(context, account, cancellationToken).ConfigureAwait(false);
        metrics.RecordSignIn(provider.Name, AuthMetrics.Success);
        AuthLog.SignedIn(logger, account.Id, provider.Name);
        await AuthEndpoints.WriteSessionAsync(context, StatusCodes.Status200OK, session).ConfigureAwait(false);
    }

    /// <summary>Rotates the refresh cookie and answers a new access token; a reused token revokes its Session.</summary>
    /// <param name="context">The current request.</param>
    /// <returns>The answer.</returns>
    public static async Task RefreshAsync(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        if (!RefreshTokens.HasCsrfHeader(context.Request))
        {
            await ProblemResults.WriteAsync(context, ServerErrors.MissingCsrfHeader()).ConfigureAwait(false);
            return;
        }

        var services = context.RequestServices;
        var cancellationToken = context.RequestAborted;
        var cookies = services.GetRequiredService<RefreshTokens>();
        var metrics = services.GetRequiredService<ToyArtMetrics>();
        var presented = RefreshTokens.Read(context.Request);
        if (presented is null)
        {
            // No cookie: there is no session to restore. A 204 (not 401) keeps an anonymous page load
            // free of failed requests; a presented but unusable token is still 401 TAE8608.
            context.Response.StatusCode = StatusCodes.Status204NoContent;
            context.Response.Headers.CacheControl = "no-store";
            return;
        }

        var now = services.GetRequiredService<TimeProvider>().GetUtcNow();
        var lifetime = services.GetRequiredService<IOptions<ToyArtOptions>>().Value.Auth.RefreshTokenLifetime;
        var replacement = RefreshTokens.NewToken();
        var rotation = await services.GetRequiredService<RefreshTokenRepository>()
            .RotateAsync(RefreshTokens.Hash(presented), RefreshTokens.Hash(replacement), now, now + lifetime, cancellationToken)
            .ConfigureAwait(false);

        var accounts = services.GetRequiredService<AccountRepository>();
        var account = rotation is { Outcome: RefreshRotationOutcome.Rotated, Session: { } active }
            ? await accounts.FindByIdAsync(active.AccountId, cancellationToken).ConfigureAwait(false)
            : null;
        if (account is null)
        {
            var reused = rotation.Outcome == RefreshRotationOutcome.Reused;
            metrics.RecordRefresh(reused ? AuthMetrics.Reused : AuthMetrics.Rejected);
            if (reused)
            {
                var logger = Logger(services);
                AuthLog.RefreshReused(logger, ToyArtErrorCodes.RefreshRejected, rotation.Session?.Id, rotation.Session?.AccountId);
            }

            cookies.Clear(context);
            await ProblemResults.WriteAsync(context, ServerErrors.RefreshRejected()).ConfigureAwait(false);
            return;
        }

        await accounts.TouchAsync(account.Id, now, cancellationToken).ConfigureAwait(false);
        cookies.Write(context, replacement);
        metrics.RecordRefresh(AuthMetrics.Rotated);
        var session = services.GetRequiredService<AuthSessions>().Respond(account with { LastSeenAt = now }, rotation.Session!.Id, now);
        await AuthEndpoints.WriteSessionAsync(context, StatusCodes.Status200OK, session).ConfigureAwait(false);
    }

    /// <summary>Revokes the cookie's Session and clears the cookie; 204 also without a cookie.</summary>
    /// <param name="context">The current request.</param>
    /// <returns>The answer.</returns>
    public static async Task LogoutAsync(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        if (!RefreshTokens.HasCsrfHeader(context.Request))
        {
            await ProblemResults.WriteAsync(context, ServerErrors.MissingCsrfHeader()).ConfigureAwait(false);
            return;
        }

        var services = context.RequestServices;
        if (RefreshTokens.Read(context.Request) is { } token)
        {
            var now = services.GetRequiredService<TimeProvider>().GetUtcNow();
            var sessionId = await services.GetRequiredService<RefreshTokenRepository>()
                .RevokeSessionByTokenAsync(RefreshTokens.Hash(token), now, context.RequestAborted).ConfigureAwait(false);
            if (sessionId is not null)
            {
                var logger = Logger(services);
                AuthLog.SignedOut(logger, sessionId);
            }
        }

        services.GetRequiredService<RefreshTokens>().Clear(context);
        context.Response.StatusCode = StatusCodes.Status204NoContent;
    }

    private static async Task<JsonElement> ReadBodyAsync(HttpRequest request)
    {
        var bytes = await RequestBodies.ReadBytesAsync(request, RequestBodies.MaxBytes).ConfigureAwait(false);
        try
        {
            if (bytes is { Length: > 0 })
            {
                using var json = JsonDocument.Parse(bytes);
                if (json.RootElement.ValueKind == JsonValueKind.Object)
                {
                    return json.RootElement.Clone();
                }
            }
        }
        catch (JsonException)
        {
            // A malformed body signs in nobody; the provider answers its own error.
        }

        using var empty = JsonDocument.Parse("{}");
        return empty.RootElement.Clone();
    }

    private static ToyArtException ErrorOf(string code, int? retryAfter) => code switch
    {
        ToyArtErrorCodes.AccountLocked => ServerErrors.AccountLocked(retryAfter ?? 1),
        ToyArtErrorCodes.Forbidden => ServerErrors.Forbidden("sign-in"),
        _ => ServerErrors.InvalidCredentials(),
    };

    private static ILogger Logger(IServiceProvider services) => AuthLog.Create(services.GetRequiredService<ILoggerFactory>());
}
