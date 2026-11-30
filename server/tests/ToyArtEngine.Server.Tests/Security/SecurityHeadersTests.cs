using System.Net;
using System.Net.Http.Headers;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using ToyArtEngine.Server.Security;
using ToyArtEngine.Server.Tests.Client;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Security;

/// <summary>SEC-09: the security headers on every kind of response, the CSP on HTML only, HSTS outside Development.</summary>
public sealed class SecurityHeadersTests
{
    [Fact]
    public async Task EveryResponseKindCarriesTheHeadersAndOnlyHtmlTheCsp()
    {
        await using var app = await ClientFilesTests.StartWithClientDirectoryAsync(settings: new Dictionary<string, string?>
        {
            ["ToyArt:RateLimits:PerIpPerMinute"] = "12",
        });
        var cancellationToken = TestContext.Current.CancellationToken;
        using var client = app.CreateClient();

        // Client HTML, a client script, a 304, health JSON, a problem and an empty 404.
        await AssertHeadersAsync(client, "/", html: true, cancellationToken);
        await AssertHeadersAsync(client, "/assets/app-1234.js", html: false, cancellationToken);
        await AssertHeadersAsync(client, "/healthz", html: false, cancellationToken);
        await AssertHeadersAsync(client, "/api/unknown", html: false, cancellationToken);
        await AssertHeadersAsync(client, "/missing.png", html: false, cancellationToken);
        using var first = await client.GetAsync(new Uri("/index.html", UriKind.Relative), cancellationToken);
        using var conditional = new HttpRequestMessage(HttpMethod.Get, new Uri("/index.html", UriKind.Relative));
        conditional.Headers.IfNoneMatch.Add(first.Headers.ETag!);
        using var notModified = await client.SendAsync(conditional, cancellationToken);
        Assert.Equal(HttpStatusCode.NotModified, notModified.StatusCode);
        AssertCommonHeaders(notModified);

        // A rate-limited answer (the limit above is used up by now).
        HttpResponseMessage? limited = null;
        for (var attempt = 0; attempt < 20 && limited is null; attempt++)
        {
            var response = await client.GetAsync(new Uri("/index.html", UriKind.Relative), cancellationToken);
            if (response.StatusCode == HttpStatusCode.TooManyRequests)
            {
                limited = response;
            }
            else
            {
                response.Dispose();
            }
        }

        Assert.NotNull(limited);
        AssertCommonHeaders(limited);
        limited.Dispose();
    }

    [Fact]
    public async Task UnhandledErrorsCarryTheHeaders()
    {
        await using var app = await EngineApp.StartAsync(configureApp: game =>
            game.MapGet("/api/game/boom", (Func<string>)(() => throw new InvalidOperationException("boom"))).AllowAnonymous());
        using var client = app.CreateClient();

        using var response = await client.GetAsync(new Uri("/api/game/boom", UriKind.Relative), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        AssertCommonHeaders(response);
    }

    [Fact]
    public async Task ProxiedHtmlGetsTheDevelopmentCspWithWebSockets()
    {
        await using var app = await EngineApp.StartAsync("Development", new Dictionary<string, string?>
        {
            ["ToyArt:Dev:ViteUrl"] = "http://127.0.0.1:" + EnvironmentGateTests.UnusedPort(),
            ["ToyArt:Dev:ViteCommand"] = "",
        });
        using var client = app.CreateClient();

        // Vite is down here, so the proxy's own HTML page answers; it is still proxy output.
        using var response = await client.GetAsync(new Uri("/", UriKind.Relative), TestContext.Current.CancellationToken);

        AssertCommonHeaders(response);
        var csp = Assert.Single(response.Headers.GetValues("Content-Security-Policy"));
        Assert.Contains("connect-src 'self' data: blob: ws: wss:;", csp, StringComparison.Ordinal);
    }

    [Fact]
    public void TheDefaultCspIsWidenedOnlyInDevelopmentAndAConfiguredOneWins()
    {
        Assert.Equal(ToyArtSecurityDefaults.ContentSecurityPolicy, SecurityHeadersMiddleware.ContentSecurityPolicyFor(new SecurityOptions(), development: false));
        Assert.Contains("ws: wss:", SecurityHeadersMiddleware.ContentSecurityPolicyFor(new SecurityOptions(), development: true), StringComparison.Ordinal);
        Assert.Equal("default-src 'none'", SecurityHeadersMiddleware.ContentSecurityPolicyFor(new SecurityOptions { ContentSecurityPolicy = "default-src 'none'" }, development: true));
    }

    [Fact]
    public async Task AConfiguredCspIsServed()
    {
        await using var app = await ClientFilesTests.StartWithClientDirectoryAsync(settings: new Dictionary<string, string?>
        {
            ["ToyArt:Security:ContentSecurityPolicy"] = "default-src 'self'",
        });
        using var client = app.CreateClient();

        using var response = await client.GetAsync(new Uri("/", UriKind.Relative), TestContext.Current.CancellationToken);

        Assert.Equal("default-src 'self'", Assert.Single(response.Headers.GetValues("Content-Security-Policy")));
    }

    [Theory]
    [InlineData("Production", "https://game.example/", true)]
    [InlineData("Production", "http://game.example/", false)]
    [InlineData("Development", "https://game.example/", false)]
    public async Task HstsOnHttpsOutsideDevelopment(string environment, string baseAddress, bool expected)
    {
        await using var app = await EngineApp.StartAsync(environment, new Dictionary<string, string?> { ["ToyArt:Dev:ViteCommand"] = "" });
        using var client = app.CreateClient(baseAddress);

        using var response = await client.GetAsync(new Uri("/healthz", UriKind.Relative), TestContext.Current.CancellationToken);

        Assert.Equal(expected, response.Headers.Contains("Strict-Transport-Security"));
        if (expected)
        {
            Assert.Equal("max-age=31536000", Assert.Single(response.Headers.GetValues("Strict-Transport-Security")));
        }
    }

    private static async Task AssertHeadersAsync(HttpClient client, string path, bool html, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, new Uri(path, UriKind.Relative));
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        using var response = await client.SendAsync(request, cancellationToken);
        AssertCommonHeaders(response);
        Assert.Equal(html, response.Headers.Contains("Content-Security-Policy"));
        if (html)
        {
            Assert.Equal(ToyArtSecurityDefaults.ContentSecurityPolicy, Assert.Single(response.Headers.GetValues("Content-Security-Policy")));
        }
    }

    private static void AssertCommonHeaders(HttpResponseMessage response)
    {
        Assert.Equal("nosniff", Assert.Single(response.Headers.GetValues("X-Content-Type-Options")));
        Assert.Equal("strict-origin-when-cross-origin", Assert.Single(response.Headers.GetValues("Referrer-Policy")));
        Assert.Equal("SAMEORIGIN", Assert.Single(response.Headers.GetValues("X-Frame-Options")));
        Assert.Equal("same-origin", Assert.Single(response.Headers.GetValues("Cross-Origin-Opener-Policy")));
    }
}
