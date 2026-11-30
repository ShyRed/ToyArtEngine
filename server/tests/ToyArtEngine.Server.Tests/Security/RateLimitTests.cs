using System.Net;
using System.Security.Claims;
using System.Text.Encodings.Web;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Security;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Security;

/// <summary>SRV-21, SEC-04: each rate-limit policy with small configured limits, the TAE8502 answer, health exempt.</summary>
public sealed class RateLimitTests
{
    private const string AccountHeader = "X-Test-Account";

    [Fact]
    public async Task ThePerIpLimitAnswersTae8502WithRetryAfter()
    {
        await using var app = await StartAsync(perIp: 3);
        using var client = app.CreateClient();
        var cancellationToken = TestContext.Current.CancellationToken;

        for (var request = 0; request < 3; request++)
        {
            using var allowed = await client.GetAsync(new Uri("/api/game/open", UriKind.Relative), cancellationToken);
            Assert.Equal(HttpStatusCode.OK, allowed.StatusCode);
        }

        using var limited = await client.GetAsync(new Uri("/api/game/open", UriKind.Relative), cancellationToken);
        await AssertRateLimitedAsync(limited, cancellationToken);
    }

    [Fact]
    public async Task HealthRoutesAreExempt()
    {
        await using var app = await StartAsync(perIp: 1);
        using var client = app.CreateClient();
        var cancellationToken = TestContext.Current.CancellationToken;

        using var used = await client.GetAsync(new Uri("/api/game/open", UriKind.Relative), cancellationToken);
        using var limited = await client.GetAsync(new Uri("/api/game/open", UriKind.Relative), cancellationToken);
        Assert.Equal(HttpStatusCode.TooManyRequests, limited.StatusCode);

        for (var request = 0; request < 5; request++)
        {
            using var health = await client.GetAsync(new Uri("/healthz", UriKind.Relative), cancellationToken);
            using var ready = await client.GetAsync(new Uri("/readyz", UriKind.Relative), cancellationToken);
            Assert.Equal(HttpStatusCode.OK, health.StatusCode);
            Assert.Equal(HttpStatusCode.OK, ready.StatusCode);
        }
    }

    [Fact]
    public async Task TheAuthPolicyLimitsPerIp()
    {
        await using var app = await StartAsync(auth: 2);
        using var client = app.CreateClient();
        var cancellationToken = TestContext.Current.CancellationToken;

        using var first = await client.PostAsync(new Uri("/api/game/sign-in", UriKind.Relative), null, cancellationToken);
        using var second = await client.PostAsync(new Uri("/api/game/sign-in", UriKind.Relative), null, cancellationToken);
        using var third = await client.PostAsync(new Uri("/api/game/sign-in", UriKind.Relative), null, cancellationToken);
        using var other = await client.GetAsync(new Uri("/api/game/open", UriKind.Relative), cancellationToken);

        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal(HttpStatusCode.OK, second.StatusCode);
        var problem = await AssertRateLimitedAsync(third, cancellationToken);
        Assert.Contains(RateLimitSetup.AuthPolicy, problem.GetProperty("detail").GetString(), StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.OK, other.StatusCode);
    }

    [Fact]
    public async Task TheAccountPolicyLimitsEachAccountSeparately()
    {
        await using var app = await StartAsync(perAccount: 2);
        using var client = app.CreateClient();
        var cancellationToken = TestContext.Current.CancellationToken;

        Assert.Equal(HttpStatusCode.OK, await StatusAsync(client, HttpMethod.Get, "/api/game/me", "alice", cancellationToken));
        Assert.Equal(HttpStatusCode.OK, await StatusAsync(client, HttpMethod.Get, "/api/game/me", "alice", cancellationToken));
        Assert.Equal(HttpStatusCode.TooManyRequests, await StatusAsync(client, HttpMethod.Get, "/api/game/me", "alice", cancellationToken));
        Assert.Equal(HttpStatusCode.OK, await StatusAsync(client, HttpMethod.Get, "/api/game/me", "bob", cancellationToken));

        // Anonymous endpoints are not counted per Account.
        Assert.Equal(HttpStatusCode.OK, await StatusAsync(client, HttpMethod.Get, "/api/game/open", "alice", cancellationToken));
    }

    [Fact]
    public async Task TheUploadPolicyLimitsEachAccount()
    {
        await using var app = await StartAsync(uploads: 1);
        using var client = app.CreateClient();
        var cancellationToken = TestContext.Current.CancellationToken;

        Assert.Equal(HttpStatusCode.OK, await StatusAsync(client, HttpMethod.Post, "/api/game/upload", "alice", cancellationToken));
        Assert.Equal(HttpStatusCode.TooManyRequests, await StatusAsync(client, HttpMethod.Post, "/api/game/upload", "alice", cancellationToken));
        Assert.Equal(HttpStatusCode.OK, await StatusAsync(client, HttpMethod.Post, "/api/game/upload", "bob", cancellationToken));
    }

    private static Task<EngineApp> StartAsync(int perIp = 1000, int auth = 1000, int perAccount = 1000, int uploads = 1000) =>
        EngineApp.StartAsync(
            settings: new Dictionary<string, string?>
            {
                ["ToyArt:RateLimits:PerIpPerMinute"] = perIp.ToString(System.Globalization.CultureInfo.InvariantCulture),
                ["ToyArt:RateLimits:AuthPerIpPerMinute"] = auth.ToString(System.Globalization.CultureInfo.InvariantCulture),
                ["ToyArt:RateLimits:PerAccountPerMinute"] = perAccount.ToString(System.Globalization.CultureInfo.InvariantCulture),
                ["ToyArt:RateLimits:UploadsPerAccountPerMinute"] = uploads.ToString(System.Globalization.CultureInfo.InvariantCulture),
            },
            configureBuilder: engine => engine.Services
                .AddAuthentication(options =>
                {
                    options.DefaultScheme = TestAuthHandler.SchemeName;
                    options.DefaultAuthenticateScheme = TestAuthHandler.SchemeName;
                    options.DefaultChallengeScheme = TestAuthHandler.SchemeName;
                })
                .AddScheme<AuthenticationSchemeOptions, TestAuthHandler>(TestAuthHandler.SchemeName, _ => { }),
            configureApp: game =>
            {
                game.MapGet("/api/game/open", () => "open").AllowAnonymous();
                game.MapPost("/api/game/sign-in", () => "signed in").AllowAnonymous().RequireRateLimiting(RateLimitSetup.AuthPolicy);
                game.MapGet("/api/game/me", () => "me").RequireAuthorization();
                game.MapPost("/api/game/upload", () => "stored").RequireAuthorization().RequireRateLimiting(RateLimitSetup.UploadPolicy);
            });

    private static async Task<HttpStatusCode> StatusAsync(HttpClient client, HttpMethod method, string path, string account, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(method, new Uri(path, UriKind.Relative));
        request.Headers.Add(AccountHeader, account);
        using var response = await client.SendAsync(request, cancellationToken);
        return response.StatusCode;
    }

    private static async Task<JsonElement> AssertRateLimitedAsync(HttpResponseMessage response, CancellationToken cancellationToken)
    {
        Assert.Equal(HttpStatusCode.TooManyRequests, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var retryAfter = response.Headers.RetryAfter?.Delta;
        Assert.NotNull(retryAfter);
        Assert.InRange(retryAfter.Value.TotalSeconds, 1, 60);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(cancellationToken));
        var problem = json.RootElement.Clone();
        Assert.Equal("TAE8502", problem.GetProperty("code").GetString());
        Assert.Equal(429, problem.GetProperty("status").GetInt32());
        Assert.Equal((int)retryAfter.Value.TotalSeconds, problem.GetProperty("retryAfterSeconds").GetInt32());
        return problem;
    }

    /// <summary>Signs a request in as the Account named in <c>X-Test-Account</c> (the auth stream's scheme is not needed here).</summary>
    private sealed class TestAuthHandler(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder)
        : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
    {
        public const string SchemeName = "Test";

        protected override Task<AuthenticateResult> HandleAuthenticateAsync()
        {
            var account = Request.Headers[AccountHeader].ToString();
            if (string.IsNullOrEmpty(account))
            {
                return Task.FromResult(AuthenticateResult.NoResult());
            }

            var identity = new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, account)], SchemeName);
            return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), SchemeName)));
        }
    }
}
