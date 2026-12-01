using System.Net;
using System.Net.WebSockets;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>NET-05, M09 contract §9.1–§9.3: the upgrade rules, Hello, Welcome, Refused and the Hello timeout.</summary>
public sealed class HandshakeTests
{
    [Fact]
    public async Task AValidHelloIsWelcomedWithTheServerSettings()
    {
        await using var app = await EngineApp.StartAsync();
        var (client, welcome) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _ = client;

        Assert.True(welcome.PlayerId >= 1);
        Assert.Equal(ProtocolInfo.Version, welcome.ProtocolVersion);
        Assert.Equal(ServerMode.Rooms, welcome.Mode);
        Assert.Equal(20, welcome.TickRateHz);
        Assert.Equal(64, welcome.ChunkSizeMeters);
        Assert.Equal(5000, welcome.HeartbeatMs);
        Assert.Equal(15000, welcome.TimeoutMs);
        Assert.Equal(60000, welcome.ResumeGraceMs);
        Assert.Equal(65536, welcome.MaxMessageBytes);
        Assert.Equal(4096, welcome.MaxComponentBytes);
        Assert.False(welcome.Resumed);
        Assert.Null(welcome.Room);
        Assert.Equal(0u, welcome.PlayerNetId);
        Assert.Equal(43, welcome.ResumeToken.Length);
        Assert.StartsWith("c", welcome.ConnectionId, StringComparison.Ordinal);
        Assert.Equal("toyart-msgpack", client.Socket.SubProtocol);
    }

    [Fact]
    public async Task AHelloOfAnotherProtocolVersionIsRefusedWithTae8902()
    {
        await using var app = await EngineApp.StartAsync();
        var token = await RealtimeTestClient.GuestTokenAsync(app);
        await using var client = await RealtimeTestClient.ConnectAsync(app.Server);

        await client.SendAsync(RealtimeTestClient.Hello(token, protocolVersion: 999));
        var refused = await client.ExpectAsync<Refused>();

        Assert.Equal(RefusalReason.VersionMismatch, refused.Reason);
        Assert.Equal("TAE8902", refused.Code);
        Assert.Equal(ProtocolInfo.Version, refused.ServerProtocolVersion);
        Assert.Equal(WebSocketCloseStatus.PolicyViolation, await client.WaitForCloseAsync());
        Assert.Contains(app.Logs.Lines, line => line.Level == LogLevel.Information && line.Message.StartsWith("TAE8902", StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("")]
    [InlineData("tae1.not.valid")]
    public async Task AHelloWithoutAValidTokenIsRefusedWithTae8903(string token)
    {
        await using var app = await EngineApp.StartAsync();
        await using var client = await RealtimeTestClient.ConnectAsync(app.Server);

        await client.SendAsync(RealtimeTestClient.Hello(token, resumeToken: "unknown-resume-token"));
        var refused = await client.ExpectAsync<Refused>();

        Assert.Equal(RefusalReason.Unauthorized, refused.Reason);
        Assert.Equal("TAE8903", refused.Code);
        Assert.Equal(WebSocketCloseStatus.PolicyViolation, await client.WaitForCloseAsync());
    }

    [Fact]
    public async Task AMessageBeforeHelloIsMalformed()
    {
        await using var app = await EngineApp.StartAsync();
        await using var client = await RealtimeTestClient.ConnectAsync(app.Server);

        await client.SendAsync(new Ping { ClientTimeMs = 5 });
        var disconnect = await client.ExpectAsync<Disconnect>();

        Assert.Equal(DisconnectReason.MalformedMessage, disconnect.Reason);
        Assert.Equal("TAE8905", disconnect.Code);
        Assert.Equal(WebSocketCloseStatus.PolicyViolation, await client.WaitForCloseAsync());
    }

    [Fact]
    public async Task NoHelloWithinTheHelloTimeoutIsRefused()
    {
        await using var app = await EngineApp.StartAsync(settings: new Dictionary<string, string?> { ["ToyArt:Realtime:HelloTimeout"] = "00:00:00.300" });
        await using var client = await RealtimeTestClient.ConnectAsync(app.Server);

        var refused = await client.ExpectAsync<Refused>();

        Assert.Equal(RefusalReason.HelloTimeout, refused.Reason);
        Assert.Equal("TAE8903", refused.Code);
    }

    [Fact]
    public async Task APingIsAnsweredWithAPong()
    {
        await using var app = await EngineApp.StartAsync();
        var (client, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var __ = client;
        var before = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

        await client.SendAsync(new Ping { ClientTimeMs = 123_456 });
        var pong = await client.ExpectAsync<Pong>();

        Assert.Equal(123_456, pong.ClientTimeMs);
        Assert.InRange(pong.ServerTimeMs, before - 1000, before + 10_000);
    }

    [Fact]
    public async Task ASilentConnectionIsClosedAfterTheTimeout()
    {
        await using var app = await EngineApp.StartAsync(settings: new Dictionary<string, string?> { ["ToyArt:Realtime:Timeout"] = "00:00:01" });
        var (client, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var __ = client;

        var disconnect = await client.ExpectAsync<Disconnect>();

        Assert.Equal(DisconnectReason.Timeout, disconnect.Reason);
    }

    [Fact]
    public async Task ARequestThatIsNoUpgradeAnswers400Tae8903()
    {
        await using var app = await EngineApp.StartAsync();
        using var http = app.CreateClient();

        using var response = await http.GetAsync(new Uri("/ws", UriKind.Relative), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        using var problem = JsonDocument.Parse(await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.Equal("TAE8903", problem.RootElement.GetProperty("code").GetString());
    }

    [Fact]
    public async Task AnUpgradeWithoutAKnownSubprotocolIsRefused()
    {
        await using var app = await EngineApp.StartAsync();
        var client = app.Server.CreateWebSocketClient();
        client.SubProtocols.Add("chat");

        var error = await Assert.ThrowsAnyAsync<Exception>(() => client.ConnectAsync(new Uri("wss://localhost/ws"), CancellationToken.None));

        Assert.Contains("400", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ConnectionsBeyondMaxConnectionsAreRefusedAsServerFull()
    {
        await using var app = await EngineApp.StartAsync(settings: new Dictionary<string, string?> { ["ToyArt:Realtime:MaxConnections"] = "1" });
        var (first, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var __ = first;
        await using var second = await RealtimeTestClient.ConnectAsync(app.Server);

        var refused = await second.ExpectAsync<Refused>();

        Assert.Equal(RefusalReason.ServerFull, refused.Reason);
    }
}
