using System.Net.WebSockets;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Realtime;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>DIST-07, M17 contract §4.3, ADR 0111: the handshake refuses a client of another engine version.</summary>
public sealed class EngineVersionHandshakeTests
{
    [Fact]
    public async Task AnotherEngineVersionIsRefusedWithTae8978AndTheServerVersion()
    {
        await using var app = await EngineApp.StartAsync();
        var token = await RealtimeTestClient.GuestTokenAsync(app);
        await using var client = await RealtimeTestClient.ConnectAsync(app.Server);

        await client.SendAsync(RealtimeTestClient.Hello(token, engineVersion: "0.0.1-old"));
        var refused = await client.ExpectAsync<Refused>();

        Assert.Equal(RefusalReason.VersionMismatch, refused.Reason);
        Assert.Equal("TAE8978", refused.Code);
        Assert.Equal(ProtocolInfo.Version, refused.ServerProtocolVersion);
        Assert.Equal(EngineVersion.Current, refused.ServerEngineVersion);
        Assert.Equal(
            $"This client is version 0.0.1-old; the server runs {EngineVersion.Current}. Reload the page to get the matching client.",
            refused.Message);
        Assert.Equal(WebSocketCloseStatus.PolicyViolation, await client.WaitForCloseAsync());
        Assert.Contains(app.Logs.Lines, line => line.Level == LogLevel.Information && line.Message.StartsWith("TAE8978", StringComparison.Ordinal));
    }

    [Fact]
    public async Task TheSameEngineVersionIsWelcomed()
    {
        await using var app = await EngineApp.StartAsync();
        var token = await RealtimeTestClient.GuestTokenAsync(app);
        await using var client = await RealtimeTestClient.ConnectAsync(app.Server);

        await client.SendAsync(RealtimeTestClient.Hello(token, engineVersion: EngineVersion.Current));
        var welcome = await client.ExpectAsync<Welcome>();

        Assert.Equal(EngineVersion.Current, welcome.EngineVersion);
    }

    [Fact]
    public async Task AnEmptyEngineVersionSkipsTheCheck()
    {
        await using var app = await EngineApp.StartAsync();
        var token = await RealtimeTestClient.GuestTokenAsync(app);
        await using var client = await RealtimeTestClient.ConnectAsync(app.Server);

        await client.SendAsync(RealtimeTestClient.Hello(token, engineVersion: ""));

        await client.ExpectAsync<Welcome>();
    }

    [Fact]
    public async Task BuildMetadataIsIgnored()
    {
        await using var app = await EngineApp.StartAsync();
        var token = await RealtimeTestClient.GuestTokenAsync(app);
        await using var client = await RealtimeTestClient.ConnectAsync(app.Server);

        await client.SendAsync(RealtimeTestClient.Hello(token, engineVersion: EngineVersion.Current + "+abc123"));

        await client.ExpectAsync<Welcome>();
    }

    [Fact]
    public async Task AProtocolMismatchWinsOverTheEngineCheck()
    {
        await using var app = await EngineApp.StartAsync();
        var token = await RealtimeTestClient.GuestTokenAsync(app);
        await using var client = await RealtimeTestClient.ConnectAsync(app.Server);

        await client.SendAsync(RealtimeTestClient.Hello(token, protocolVersion: 999, engineVersion: "0.0.1-old"));
        var refused = await client.ExpectAsync<Refused>();

        Assert.Equal("TAE8902", refused.Code);
        Assert.Null(refused.ServerEngineVersion);
    }

    [Theory]
    [InlineData("0.1.0", "0.1.0")]
    [InlineData("0.1.0+sha.1", "0.1.0")]
    [InlineData("0.1.0-preview.1+a+b", "0.1.0-preview.1")]
    [InlineData("+meta", "")]
    public void StripBuildRemovesEverythingFromTheFirstPlus(string version, string expected) =>
        Assert.Equal(expected, RealtimeHandshake.StripBuild(version));
}
