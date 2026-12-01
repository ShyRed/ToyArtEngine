using System.Net.WebSockets;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>NET-04, M09 contract §4.2: <c>toyart-json</c> is allowed in Development by default, refused (TAE8915) otherwise, and the switch wins.</summary>
public sealed class JsonDebugTests
{
    [Theory]
    [InlineData("Development", null)]
    [InlineData("Testing", "true")]
    public async Task JsonDebugModeSpeaksTheJsonFormInTextFrames(string environment, string? allow)
    {
        await using var app = await StartAsync(environment, allow);
        var token = await RealtimeTestClient.GuestTokenAsync(app);
        await using var client = await RealtimeTestClient.ConnectAsync(app.Server, "toyart-json");

        var welcome = await client.HelloAsync(token);
        var joined = await client.QuickJoinAsync();
        var snapshot = await client.ExpectAsync<Snapshot>();

        Assert.Equal("toyart-json", client.Socket.SubProtocol);
        Assert.True(welcome.PlayerId >= 1);
        Assert.Equal("level.test", joined.Room.Level);
        Assert.True(snapshot.Full);
    }

    [Theory]
    [InlineData("Testing", null)]
    [InlineData("Production", null)]
    [InlineData("Development", "false")]
    public async Task JsonDebugModeIsRefusedWithTae8915(string environment, string? allow)
    {
        await using var app = await StartAsync(environment, allow);
        await using var client = await RealtimeTestClient.ConnectAsync(app.Server, "toyart-json");

        var refused = await client.ExpectAsync<Refused>();

        Assert.Equal(RefusalReason.JsonDebugDisabled, refused.Reason);
        Assert.Equal("TAE8915", refused.Code);
        Assert.Equal(WebSocketCloseStatus.PolicyViolation, await client.WaitForCloseAsync());
    }

    private static Task<EngineApp> StartAsync(string environment, string? allow) =>
        EngineApp.StartAsync(environment, new Dictionary<string, string?>
        {
            ["ToyArt:Realtime:AllowJsonDebug"] = allow,
            ["ToyArt:Dev:ViteCommand"] = "",
            ["ToyArt:Project:Storage"] = "files",
        });
}
