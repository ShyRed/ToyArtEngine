using System.Net;
using System.Text.Json;
using ToyArtEngine.Server.Tests.TestServer;
using Xunit;

namespace ToyArtEngine.Server.Tests;

/// <summary>Smoke test: the DevHost starts through AddToyArtEngine/MapToyArtEngine, migrates and answers health checks.</summary>
public sealed class HealthEndpointTests(ToyArtTestHost host) : IClassFixture<ToyArtTestHost>
{
    [Fact]
    public async Task HealthzAnswersOk()
    {
        using var client = host.CreateClient();
        var cancellationToken = TestContext.Current.CancellationToken;

        using var response = await client.GetAsync(new Uri("/healthz", UriKind.Relative), cancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(cancellationToken));
        Assert.Equal("ok", json.RootElement.GetProperty("status").GetString());
    }

    [Fact]
    public async Task ReadyzReportsTheMigratedDatabase()
    {
        using var client = host.CreateClient();
        var cancellationToken = TestContext.Current.CancellationToken;

        using var response = await client.GetAsync(new Uri("/readyz", UriKind.Relative), cancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(cancellationToken));
        Assert.Equal("ready", json.RootElement.GetProperty("status").GetString());
        var database = Assert.Single(json.RootElement.GetProperty("checks").EnumerateArray(), check => check.GetProperty("name").GetString() == "database");
        Assert.True(database.GetProperty("ready").GetBoolean());
    }

    [Fact]
    public async Task TheOldHealthRouteIsGone()
    {
        using var client = host.CreateClient();

        using var response = await client.GetAsync(new Uri("/api/health", UriKind.Relative), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }
}
