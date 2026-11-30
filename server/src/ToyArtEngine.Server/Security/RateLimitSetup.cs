using System.Globalization;
using System.Security.Claims;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.Security;

/// <summary>
/// The rate limits of §6.2 (SRV-21, SEC-04): fixed one-minute windows, no queue, a 429 TAE8502
/// problem with <c>Retry-After</c> on rejection.
/// </summary>
/// <remarks>
/// The global limiter chains two limiters: per client IP on every request (health routes opt out
/// with <c>DisableRateLimiting</c>; the Development dev proxy is exempt) and <see cref="AccountPolicy"/>
/// per Account on every <c>/api</c> endpoint that is not anonymous. Endpoints add
/// <see cref="AuthPolicy"/> or <see cref="UploadPolicy"/> with <c>RequireRateLimiting</c>.
/// </remarks>
internal static class RateLimitSetup
{
    /// <summary>Per client IP on guest, register, login and refresh (<c>RateLimits:AuthPerIpPerMinute</c>).</summary>
    public const string AuthPolicy = "toyart-auth";

    /// <summary>Per Account on every authenticated <c>/api</c> endpoint (<c>RateLimits:PerAccountPerMinute</c>); part of the global limiter.</summary>
    public const string AccountPolicy = "toyart-account";

    /// <summary>Per Account on asset uploads (<c>RateLimits:UploadsPerAccountPerMinute</c>).</summary>
    public const string UploadPolicy = "toyart-upload";

    /// <summary>The name used in TAE8502 when the per-IP part of the global limiter rejected.</summary>
    public const string GlobalPolicy = "toyart-ip";

    private static readonly TimeSpan Window = TimeSpan.FromMinutes(1);

    /// <summary>Registers the rate limiter and its policies.</summary>
    /// <param name="services">The application's services.</param>
    public static void Add(IServiceCollection services)
    {
        ArgumentNullException.ThrowIfNull(services);
        services.AddRateLimiter(_ => { });
        services.AddOptions<RateLimiterOptions>()
            .Configure<IOptions<ToyArtOptions>, IHostEnvironment>((limiter, options, environment) =>
                Configure(limiter, options.Value.RateLimits, environment.IsDevelopment()));
    }

    /// <summary>The Account id of a signed-in principal (the <c>NameIdentifier</c> claim), or null.</summary>
    /// <param name="user">The request's principal.</param>
    /// <returns>The Account id, or null when the request is anonymous.</returns>
    public static string? AccountIdOf(ClaimsPrincipal user)
    {
        ArgumentNullException.ThrowIfNull(user);
        return user.Identity?.IsAuthenticated == true ? user.FindFirstValue(ClaimTypes.NameIdentifier) ?? user.Identity.Name : null;
    }

    private static void Configure(RateLimiterOptions limiter, RateLimitOptions limits, bool development)
    {
        limiter.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
        limiter.GlobalLimiter = PartitionedRateLimiter.CreateChained(
            PartitionedRateLimiter.Create<HttpContext, string>(context =>
                IsDevProxyRequest(context, development)
                    ? RateLimitPartition.GetNoLimiter("dev-proxy")
                    : FixedWindow("ip:" + ClientIp(context), limits.PerIpPerMinute)),
            PartitionedRateLimiter.Create<HttpContext, string>(context =>
                IsAuthenticatedApiEndpoint(context)
                    ? FixedWindow("account:" + AccountOrIp(context), limits.PerAccountPerMinute)
                    : RateLimitPartition.GetNoLimiter("not-account")));

        limiter.AddPolicy(AuthPolicy, context => FixedWindow("ip:" + ClientIp(context), limits.AuthPerIpPerMinute));
        limiter.AddPolicy(UploadPolicy, context => FixedWindow("account:" + AccountOrIp(context), limits.UploadsPerAccountPerMinute));
        limiter.OnRejected = WriteRejectionAsync;
    }

    private static RateLimitPartition<string> FixedWindow(string key, int permitLimit) =>
        RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = permitLimit,
            Window = Window,
            QueueLimit = 0,
            AutoReplenishment = true,
        });

    private static string ClientIp(HttpContext context) => context.Connection.RemoteIpAddress?.ToString() ?? "unknown";

    private static string AccountOrIp(HttpContext context) => AccountIdOf(context.User) ?? ClientIp(context);

    /// <summary>A request no endpoint handles in Development goes to Vite and is not limited (§6.2).</summary>
    private static bool IsDevProxyRequest(HttpContext context, bool development) =>
        development && context.GetEndpoint() is null && !context.Request.Path.StartsWithSegments("/api", StringComparison.OrdinalIgnoreCase);

    private static bool IsAuthenticatedApiEndpoint(HttpContext context) =>
        context.Request.Path.StartsWithSegments("/api", StringComparison.OrdinalIgnoreCase)
        && context.GetEndpoint() is { } endpoint
        && endpoint.Metadata.GetMetadata<IAllowAnonymous>() is null;

    private static async ValueTask WriteRejectionAsync(OnRejectedContext rejected, CancellationToken cancellationToken)
    {
        var retryAfter = rejected.Lease.TryGetMetadata(MetadataName.RetryAfter, out var wait) ? wait : Window;
        var seconds = Math.Max(1, (int)Math.Ceiling(retryAfter.TotalSeconds));
        var context = rejected.HttpContext;
        var policy = context.GetEndpoint()?.Metadata.GetMetadata<EnableRateLimitingAttribute>()?.PolicyName
            ?? (IsAuthenticatedApiEndpoint(context) ? AccountPolicy : GlobalPolicy);
        context.Response.Headers.RetryAfter = seconds.ToString(CultureInfo.InvariantCulture);
        await ProblemResults.WriteAsync(context, ServerErrors.RateLimited(policy, seconds), retryAfterSeconds: seconds).ConfigureAwait(false);
    }
}
