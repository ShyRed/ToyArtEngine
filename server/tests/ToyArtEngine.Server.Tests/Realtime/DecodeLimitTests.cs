using System.Buffers;
using System.Diagnostics.Metrics;
using System.Net.WebSockets;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>
/// SEC-03, M09 contract §4.3: an oversized message closes with 1009 and TAE8904 before anything is
/// decoded; a too-deep, malformed or invalid message gets <c>Disconnect malformedMessage</c> (TAE8905)
/// and close 1008; no Room command is posted for either.
/// </summary>
public sealed class DecodeLimitTests
{
    [Fact]
    public async Task AMessageOneByteOverTheLimitClosesWith1009AndTae8904()
    {
        await using var app = await EngineApp.StartAsync();
        using var metrics = new MetricRecorder(app.Service<IMeterFactory>());
        var (client, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var __ = client;

        await client.SendRawAsync(new byte[65_537]);

        Assert.Equal(WebSocketCloseStatus.MessageTooBig, await client.WaitForCloseAsync());
        Assert.DoesNotContain(client.Received, message => message is Disconnect);
        Assert.Contains(app.Logs.Lines, line => line.Level == LogLevel.Warning && line.Message.StartsWith("TAE8904", StringComparison.Ordinal));
        Assert.Equal(1, metrics.Sum("toyart.realtime.rejected", "reason=tooLarge"));
    }

    [Fact]
    public async Task AMessageAtTheLimitIsDecodedAndJudgedByTheSchema()
    {
        await using var app = await EngineApp.StartAsync(settings: new Dictionary<string, string?> { ["ToyArt:Realtime:MaxMessageBytes"] = "2000" });
        var (client, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var __ = client;

        // Exactly 2000 bytes: received and decoded; its level string breaks the schema's 128 characters,
        // so it is rejected as malformed (TAE8905, 1008), not as too large (1009).
        var padded = MsgPack.Encode(new object[] { MessageIds.ListRooms, new object[] { 1, new string('a', 2000 - 7) } });
        Assert.Equal(2000, padded.Length);
        await client.SendRawAsync(padded);

        var disconnect = await client.ExpectAsync<Disconnect>();
        Assert.Equal("TAE8905", disconnect.Code);
        Assert.Equal(WebSocketCloseStatus.PolicyViolation, await client.WaitForCloseAsync());
    }

    [Fact]
    public async Task AMessageNestedThirteenDeepIsRejectedAndPostsNoRoomCommand()
    {
        await using var app = await EngineApp.StartAsync();
        using var metrics = new MetricRecorder(app.Service<IMeterFactory>());
        var (client, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var __ = client;

        // A QuickJoin with an extra trailing field nested to depth 13 (envelope = 1, fields = 2).
        await client.SendRawAsync(QuickJoinNested(13));

        var disconnect = await client.ExpectAsync<Disconnect>();
        Assert.Equal(DisconnectReason.MalformedMessage, disconnect.Reason);
        Assert.Equal("TAE8905", disconnect.Code);
        Assert.Equal(WebSocketCloseStatus.PolicyViolation, await client.WaitForCloseAsync());
        Assert.Empty(app.Service<RoomManager>().Rooms);
        Assert.Contains(app.Logs.Lines, line => line.Level == LogLevel.Warning && line.Message.StartsWith("TAE8905", StringComparison.Ordinal));
        Assert.Equal(1, metrics.Sum("toyart.realtime.rejected", "reason=malformed"));
    }

    [Fact]
    public async Task TwelveDeepIsAccepted()
    {
        await using var app = await EngineApp.StartAsync();
        var (client, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var __ = client;

        await client.SendRawAsync(QuickJoinNested(12));

        var joined = await client.ExpectAsync<RoomJoined>();
        Assert.Equal("level.test", joined.Room.Level);
    }

    public static TheoryData<string> InvalidMessages() => ["toClient", "unknownId", "stringOverLimit", "integerOutOfRange", "notAnEnvelope", "secondHello"];

    [Theory]
    [MemberData(nameof(InvalidMessages))]
    public async Task InvalidMessagesAreRejectedWithTae8905(string kind)
    {
        await using var app = await EngineApp.StartAsync();
        var (client, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var __ = client;

        var bytes = kind switch
        {
            "toClient" => ProtocolCodec.Encode(new RoomLeft { RequestId = 1, Reason = LeaveReason.Left, Code = "" }),
            "unknownId" => MsgPack.Encode(new object[] { 9999, Array.Empty<object>() }),
            "stringOverLimit" => MsgPack.Encode(new object[] { MessageIds.QuickJoin, new object[] { 1, new string('a', 129), Array.Empty<object>() } }),
            "integerOutOfRange" => MsgPack.Encode(new object[] { MessageIds.OwnedUpdate, new object[] { 1, 0, Array.Empty<object>() } }), // playerId min 1
            "secondHello" => ProtocolCodec.Encode(RealtimeTestClient.Hello("x")),
            _ => [0xC1],
        };

        await client.SendRawAsync(bytes);

        var disconnect = await client.ExpectAsync<Disconnect>();
        Assert.Equal("TAE8905", disconnect.Code);
        Assert.Equal(WebSocketCloseStatus.PolicyViolation, await client.WaitForCloseAsync());
    }

    [Fact]
    public async Task AnOwnedUpdateForAnotherPlayerIdIsMalformed()
    {
        await using var app = await EngineApp.StartAsync();
        var (client, welcome) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var __ = client;

        await client.SendAsync(new OwnedUpdate { ClientSeq = 1, PlayerId = welcome.PlayerId + 1 });

        var disconnect = await client.ExpectAsync<Disconnect>();
        Assert.Equal("TAE8905", disconnect.Code);
    }

    /// <summary>A QuickJoin whose extra trailing field nests arrays so the whole message is <paramref name="depth"/> deep.</summary>
    private static byte[] QuickJoinNested(int depth)
    {
        object nested = Array.Empty<object>();
        for (var level = depth; level > 3; level--)
        {
            nested = new[] { nested };
        }

        return MsgPack.Encode(new object[] { MessageIds.QuickJoin, new object[] { 1, "level.test", Array.Empty<object>(), nested } });
    }
}

/// <summary>Writes plain MessagePack from ints, strings and object arrays (for messages the generated codec refuses to write).</summary>
internal static class MsgPack
{
    /// <summary>The MessagePack bytes of <paramref name="value"/>.</summary>
    public static byte[] Encode(object value)
    {
        var buffer = new ArrayBufferWriter<byte>();
        var writer = new MessagePack.MessagePackWriter(buffer);
        Write(ref writer, value);
        writer.Flush();
        return buffer.WrittenSpan.ToArray();
    }

    private static void Write(ref MessagePack.MessagePackWriter writer, object value)
    {
        switch (value)
        {
            case int number:
                writer.Write(number);
                break;
            case string text:
                writer.Write(text);
                break;
            case bool flag:
                writer.Write(flag);
                break;
            case byte[] bytes:
                writer.Write(bytes);
                break;
            case object[] items:
                writer.WriteArrayHeader(items.Length);
                foreach (var item in items)
                {
                    Write(ref writer, item);
                }

                break;
            default:
                throw new ArgumentException("Unsupported value " + value, nameof(value));
        }
    }
}
