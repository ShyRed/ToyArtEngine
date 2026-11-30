using System.Net;
using System.Text.Json;
using ToyArtEngine.Server.Tests.TestServer;
using Xunit;

namespace ToyArtEngine.Server.Tests.Health;

/// <summary>The DevHost (through AddToyArtEngine/MapToyArtEngine) migrates its database, reports it ready and no longer maps the old route.</summary>
public sealed class DevHostHealthTests(ToyArtTestHost host) : IClassFixture<ToyArtTestHost>
{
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
