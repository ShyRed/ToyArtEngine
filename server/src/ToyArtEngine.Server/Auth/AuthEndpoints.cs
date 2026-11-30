using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Accounts;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Auth;

/// <summary>
/// Maps <c>/api/auth/*</c> (§9.7): guest, register and upgrade here; login, refresh and logout in
/// <see cref="SignInEndpoints"/>. Called by MapToyArtEngine. Handlers are plain
/// <see cref="RequestDelegate"/>s that read bodies through source-generated metadata (AOT safe).
/// </summary>
internal static class AuthEndpoints
{
    /// <summary>The rate-limit policy of guest, register, login and refresh (§6.2).</summary>
    public const string AuthRateLimitPolicy = "toyart-auth";

    /// <summary>Maps the routes of this feature and resolves the signing keys and providers (startup errors, S6).</summary>
    /// <param name="endpoints">The application's endpoint route builder.</param>
    public static void Map(IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);

        // Resolve now, so a missing signing key (TAE8501) or a duplicate provider (TAE8503) stops startup.
        endpoints.ServiceProvider.GetRequiredService<SigningKeys>();
        endpoints.ServiceProvider.GetRequiredService<AuthProviderRegistry>();

        var auth = endpoints.MapGroup("/api/auth");
        auth.MapPost("/guest", GuestAsync).AllowAnonymous().RequireRateLimiting(AuthRateLimitPolicy);
        auth.MapPost("/register", RegisterAsync).AllowAnonymous().RequireRateLimiting(AuthRateLimitPolicy);
        auth.MapPost("/login", SignInEndpoints.LoginAsync).AllowAnonymous().RequireRateLimiting(AuthRateLimitPolicy);
        auth.MapPost("/refresh", SignInEndpoints.RefreshAsync).AllowAnonymous().RequireRateLimiting(AuthRateLimitPolicy);
        auth.MapPost("/logout", SignInEndpoints.LogoutAsync).AllowAnonymous();
        auth.MapPost("/upgrade", UpgradeAsync).RequireAuthorization(ToyArtPolicies.Player);
    }

    /// <summary>Writes a <see cref="SessionResponse"/> (never cached: it carries an access token).</summary>
    /// <param name="context">The current request.</param>
    /// <param name="status">200 or 201.</param>
    /// <param name="session">The answer.</param>
    /// <returns>The write.</returns>
    public static Task WriteSessionAsync(HttpContext context, int status, SessionResponse session)
    {
        context.Response.StatusCode = status;
        context.Response.Headers.CacheControl = "no-store";
        return context.Response.WriteAsJsonAsync(session, ToyArtJsonContext.Default.SessionResponse, cancellationToken: context.RequestAborted);
    }

    private static async Task GuestAsync(HttpContext context)
    {
        var services = context.RequestServices;
        var cancellationToken = context.RequestAborted;
        var body = await RequestBodies.ReadAsync(context.Request, ToyArtJsonContext.Default.GuestRequest).ConfigureAwait(false);
        var problems = new List<ToyArtProblemItem>();
        var displayName = body?.DisplayName is { } given ? AccountRules.CheckDisplayName(given, problems) : AccountRules.NewGuestName();
        if (problems.Count > 0)
        {
            await ProblemResults.WriteAsync(context, ServerErrors.InvalidAccountField(), problems).ConfigureAwait(false);
            return;
        }

        var now = services.GetRequiredService<TimeProvider>().GetUtcNow();
        var account = new AccountRecord(AccountRules.NewAccountId(), null, displayName, null, [AccountRules.PlayerRole], now, now);
        await services.GetRequiredService<AccountRepository>().InsertAsync(account, cancellationToken).ConfigureAwait(false);
        services.GetRequiredService<AuthMetrics>().AccountCreated(AuthMetrics.Guest);
        var session = await services.GetRequiredService<AuthSessions>().StartAsync(context, account, cancellationToken).ConfigureAwait(false);
        await WriteSessionAsync(context, StatusCodes.Status201Created, session).ConfigureAwait(false);
    }

    private static async Task RegisterAsync(HttpContext context)
    {
        var services = context.RequestServices;
        var cancellationToken = context.RequestAborted;
        var body = await RequestBodies.ReadAsync(context.Request, ToyArtJsonContext.Default.RegisterRequest).ConfigureAwait(false);
        var check = await RegistrationCheck.RunAsync(body, services.GetRequiredService<PasswordPolicy>(), cancellationToken).ConfigureAwait(false);
        if (check.Error is { } error)
        {
            await ProblemResults.WriteAsync(context, error, check.Problems).ConfigureAwait(false);
            return;
        }

        var iterations = services.GetRequiredService<IOptions<ToyArtOptions>>().Value.Auth.PasswordIterations;
        var now = services.GetRequiredService<TimeProvider>().GetUtcNow();
        var account = new AccountRecord(
            AccountRules.NewAccountId(), check.Username, check.DisplayName, PasswordHasher.Hash(check.Password, iterations),
            [AccountRules.PlayerRole], now, now);
        var accounts = services.GetRequiredService<AccountRepository>();
        if (!await accounts.InsertAsync(account, cancellationToken).ConfigureAwait(false))
        {
            await ProblemResults.WriteAsync(context, ServerErrors.UsernameTaken(check.Username)).ConfigureAwait(false);
            return;
        }

        services.GetRequiredService<AuthMetrics>().AccountCreated(AuthMetrics.Registered);
        var sessions = services.GetRequiredService<AuthSessions>();
        account = await sessions.RecordSignInAsync(account, cancellationToken).ConfigureAwait(false);
        var session = await sessions.StartAsync(context, account, cancellationToken).ConfigureAwait(false);
        await WriteSessionAsync(context, StatusCodes.Status201Created, session).ConfigureAwait(false);
    }

    private static async Task UpgradeAsync(HttpContext context)
    {
        var services = context.RequestServices;
        var cancellationToken = context.RequestAborted;
        var accounts = services.GetRequiredService<AccountRepository>();
        var accountId = ToyArtClaims.AccountId(context.User);
        var current = await accounts.FindByIdAsync(accountId, cancellationToken).ConfigureAwait(false);
        if (current is null)
        {
            await ProblemResults.WriteAsync(context, ServerErrors.NotAuthenticated()).ConfigureAwait(false);
            return;
        }

        if (current.Username is not null)
        {
            await ProblemResults.WriteAsync(context, ServerErrors.NotAGuest()).ConfigureAwait(false);
            return;
        }

        var body = await RequestBodies.ReadAsync(context.Request, ToyArtJsonContext.Default.RegisterRequest).ConfigureAwait(false);
        var check = await RegistrationCheck.RunAsync(body, services.GetRequiredService<PasswordPolicy>(), cancellationToken).ConfigureAwait(false);
        if (check.Error is { } error)
        {
            await ProblemResults.WriteAsync(context, error, check.Problems).ConfigureAwait(false);
            return;
        }

        var iterations = services.GetRequiredService<IOptions<ToyArtOptions>>().Value.Auth.PasswordIterations;
        var outcome = await accounts.UpgradeGuestAsync(
            accountId, check.Username, PasswordHasher.Hash(check.Password, iterations), check.DisplayName, cancellationToken).ConfigureAwait(false);
        ToyArtException? failure = outcome switch
        {
            GuestUpgradeOutcome.Upgraded => null,
            GuestUpgradeOutcome.NotAGuest => ServerErrors.NotAGuest(),
            GuestUpgradeOutcome.UsernameTaken => ServerErrors.UsernameTaken(check.Username),
            _ => ServerErrors.NotAuthenticated(),
        };
        if (failure is not null)
        {
            await ProblemResults.WriteAsync(context, failure).ConfigureAwait(false);
            return;
        }

        // The guest's Session ends; the registered Account starts a fresh one (same Account id).
        var time = services.GetRequiredService<TimeProvider>();
        if (ToyArtClaims.SessionId(context.User) is { } oldSession)
        {
            await services.GetRequiredService<RefreshTokenRepository>().RevokeSessionAsync(oldSession, time.GetUtcNow(), cancellationToken)
                .ConfigureAwait(false);
        }

        var sessions = services.GetRequiredService<AuthSessions>();
        var upgraded = await accounts.FindByIdAsync(accountId, cancellationToken).ConfigureAwait(false) ?? current;
        upgraded = await sessions.RecordSignInAsync(upgraded, cancellationToken).ConfigureAwait(false);
        var session = await sessions.StartAsync(context, upgraded, cancellationToken).ConfigureAwait(false);
        await WriteSessionAsync(context, StatusCodes.Status200OK, session).ConfigureAwait(false);
    }
}
