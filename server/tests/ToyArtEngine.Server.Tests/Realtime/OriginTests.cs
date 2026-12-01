using System.Net;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>SEC-13, M09 contract §9.1: a foreign Origin gets 403 TAE8901 before the upgrade; the own, listed and missing origins are accepted.</summary>
public sealed class OriginTests
{
    [Fact]
    public async Task AForeignOriginIsRefusedWith403Tae8901()
    {
        await using var app = await EngineApp.StartAsync();
        using var http = app.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Get, new Uri("/ws", UriKind.Relative));
        request.Headers.Add("Origin", "https://evil.example");

        using var response = await http.SendAsync(request, TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        using var problem = JsonDocument.Parse(await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.Equal("TAE8901", problem.RootElement.GetProperty("code").GetString());
        Assert.Contains(app.Logs.Lines, line => line.Level == LogLevel.Warning && line.Message.StartsWith("TAE8901", StringComparison.Ordinal));
    }

    [Fact]
    public async Task AForeignOriginCannotUpgrade()
    {
        await using var app = await EngineApp.StartAsync();

        var error = await Assert.ThrowsAnyAsync<Exception>(() => RealtimeTestClient.ConnectAsync(app.Server, origin: "https://evil.example"));

        Assert.Contains("403", error.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("https://localhost")]
    [InlineData("HTTPS://LOCALHOST:443")]
    [InlineData("https://game.example")]
    public async Task TheOwnTheListedAndAMissingOriginAreAccepted(string? origin)
    {
        await using var app = await EngineApp.StartAsync(settings: new Dictionary<string, string?>
        {
            ["ToyArt:Realtime:AllowedOrigins:0"] = "https://GAME.example",
        });
        var token = await RealtimeTestClient.GuestTokenAsync(app);
        await using var client = await RealtimeTestClient.ConnectAsync(app.Server, origin: origin);

        var welcome = await client.HelloAsync(token);

        Assert.True(welcome.PlayerId >= 1);
    }

    [Fact]
    public async Task DevelopmentAlsoAllowsTheViteOrigin()
    {
        await using var app = await EngineApp.StartAsync("Development", new Dictionary<string, string?> { ["ToyArt:Dev:ViteCommand"] = "" });
        var token = await RealtimeTestClient.GuestTokenAsync(app);
        await using var client = await RealtimeTestClient.ConnectAsync(app.Server, origin: "http://localhost:5173");

        var welcome = await client.HelloAsync(token);

        Assert.True(welcome.PlayerId >= 1);
    }
}
