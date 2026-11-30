using System.Net;
using System.Text.Json;
using ToyArtEngine.Server.Health;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Health;

/// <summary>SRV-30: /healthz and /readyz, GET and HEAD, no-store, 503 with a failing check, no rate limit.</summary>
public sealed class HealthEndpointsTests
{
    [Fact]
    public async Task HealthzAnswersOkForGetAndHeadWithNoStore()
    {
        await using var app = await EngineApp.StartAsync();
        using var client = app.CreateClient();
        var cancellationToken = TestContext.Current.CancellationToken;

        using var get = await client.GetAsync(new Uri("/healthz", UriKind.Relative), cancellationToken);
        using var head = await client.SendAsync(new HttpRequestMessage(HttpMethod.Head, new Uri("/healthz", UriKind.Relative)), cancellationToken);

        Assert.Equal(HttpStatusCode.OK, get.StatusCode);
        Assert.Equal("{\"status\":\"ok\"}", await get.Content.ReadAsStringAsync(cancellationToken));
        Assert.True(get.Headers.CacheControl?.NoStore);
        Assert.Equal(HttpStatusCode.OK, head.StatusCode);
        Assert.True(head.Headers.CacheControl?.NoStore);
        Assert.Empty(await head.Content.ReadAsByteArrayAsync(cancellationToken));
    }

    [Fact]
    public async Task ReadyzIs503WhenACheckFailsOrThrows()
    {
        await using var app = await EngineApp.StartAsync(configureBuilder: engine =>
            engine.AddReadinessCheck<NotReadyCheck>().AddReadinessCheck<ThrowingCheck>());
        using var client = app.CreateClient();
        var cancellationToken = TestContext.Current.CancellationToken;

        using var response = await client.GetAsync(new Uri("/readyz", UriKind.Relative), cancellationToken);
        using var head = await client.SendAsync(new HttpRequestMessage(HttpMethod.Head, new Uri("/readyz", UriKind.Relative)), cancellationToken);

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, head.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(cancellationToken));
        Assert.Equal("unready", json.RootElement.GetProperty("status").GetString());
        var checks = json.RootElement.GetProperty("checks").EnumerateArray()
            .ToDictionary(check => check.GetProperty("name").GetString()!, check => check.GetProperty("ready").GetBoolean());
        Assert.Equal(new Dictionary<string, bool> { ["database"] = true, ["not-ready"] = false, ["throws"] = false }, checks);
    }

    [Fact]
    public async Task HealthRoutesAreNeverRateLimited()
    {
        await using var app = await EngineApp.StartAsync(settings: new Dictionary<string, string?> { ["ToyArt:RateLimits:PerIpPerMinute"] = "1" });
        using var client = app.CreateClient();
        var cancellationToken = TestContext.Current.CancellationToken;

        for (var request = 0; request < 5; request++)
        {
            using var health = await client.GetAsync(new Uri("/healthz", UriKind.Relative), cancellationToken);
            using var ready = await client.GetAsync(new Uri("/readyz", UriKind.Relative), cancellationToken);
            Assert.Equal(HttpStatusCode.OK, health.StatusCode);
            Assert.Equal(HttpStatusCode.OK, ready.StatusCode);
        }
    }

    private sealed class NotReadyCheck : IReadinessCheck
    {
        public string Name => "not-ready";

        public ValueTask<bool> IsReadyAsync(CancellationToken cancellationToken) => ValueTask.FromResult(false);
    }

    private sealed class ThrowingCheck : IReadinessCheck
    {
        public string Name => "throws";

        public ValueTask<bool> IsReadyAsync(CancellationToken cancellationToken) => throw new InvalidOperationException("not yet");
    }
}
