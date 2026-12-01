using System.Diagnostics.Metrics;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>
/// SRV-34, M09 contract §9.6: a Game Component the server has no type for replicates as an opaque
/// blob, forwarded byte for byte; oversized blobs and unknown ids are dropped with TAE8912 while the
/// rest of the update applies.
/// </summary>
public sealed class ComponentBlobTests
{
    [Fact]
    public async Task A4096ByteBlobIsForwardedByteIdentical()
    {
        await using var app = await EngineApp.StartAsync();
        var (a, welcomeA) = await RealtimeTestClient.ConnectGuestAsync(app);
        var (b, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _ = a;
        await using var __ = b;
        var joinedA = await a.QuickJoinAsync("level.test", "toyBadge");
        await b.QuickJoinAsync("level.test", "toyBadge");
        var badgeId = Assert.Single(joinedA.ComponentNames, entry => entry.Name == "toyBadge").ComponentId;
        var data = new byte[4096];
        new Random(7).NextBytes(data);

        await a.SendAsync(Update(welcomeA.PlayerId, joinedA.PlayerNetId, new ComponentBlob { ComponentId = badgeId, Data = data }));
        var snapshot = await b.ExpectAsync<Snapshot>(candidate => candidate.Spawns.Any(spawn => spawn.NetId == joinedA.PlayerNetId));

        var blob = Assert.Single(snapshot.Spawns.Single(spawn => spawn.NetId == joinedA.PlayerNetId).Components);
        Assert.Equal(badgeId, blob.ComponentId);
        Assert.Equal(data, blob.Data);
    }

    [Fact]
    public async Task ABlobOverTheSchemaCapIsAMalformedMessage()
    {
        await using var app = await EngineApp.StartAsync();
        var (a, welcomeA) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _ = a;
        var joinedA = await a.QuickJoinAsync("level.test", "toyBadge");

        // 4097 bytes break the schema's bytes(4096): the decoder refuses the whole message (§4.3).
        await a.SendRawAsync(MsgPack.Encode(new object[]
        {
            MessageIds.OwnedUpdate,
            new object[] { 1, welcomeA.PlayerId, new object[] { OwnedState(joinedA.PlayerNetId, 4097) } },
        }));

        var disconnect = await a.ExpectAsync<Disconnect>();
        Assert.Equal("TAE8905", disconnect.Code);
        Assert.Contains("components[0].data", disconnect.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ABlobOverMaxComponentBytesIsDroppedWithTae8912AndTheRestApplies()
    {
        await using var app = await EngineApp.StartAsync(settings: new Dictionary<string, string?> { ["ToyArt:Realtime:MaxComponentBytes"] = "100" });
        using var metrics = new MetricRecorder(app.Service<IMeterFactory>());
        var (a, welcomeA) = await RealtimeTestClient.ConnectGuestAsync(app);
        var (b, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _ = a;
        await using var __ = b;
        var joinedA = await a.QuickJoinAsync("level.test", "toyBadge", "characterState");
        await b.QuickJoinAsync();

        await a.SendAsync(Update(
            welcomeA.PlayerId,
            joinedA.PlayerNetId,
            new ComponentBlob { ComponentId = 1, Data = new byte[101] },
            new ComponentBlob { ComponentId = 2, Data = new byte[100] }));
        var snapshot = await b.ExpectAsync<Snapshot>(candidate => candidate.Spawns.Any(spawn => spawn.NetId == joinedA.PlayerNetId));

        var spawn = snapshot.Spawns.Single(entry => entry.NetId == joinedA.PlayerNetId);
        Assert.Equal(2, Assert.Single(spawn.Components).ComponentId);
        Assert.Equal(1234, spawn.Transform.X);
        Assert.Contains(app.Logs.Lines, line => line.Level == LogLevel.Warning && line.Message.StartsWith("TAE8912", StringComparison.Ordinal));
        Assert.Equal(1, metrics.Sum("toyart.realtime.rejected", "reason=componentTooLarge"));
    }

    [Fact]
    public async Task OversizedAndUnknownBlobsAreDroppedInTheRoom()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (room, joined) = kit.QuickJoin(a, ca, components: ["toyBadge"]);

        RoomTestKit.Post(a, ca, 1, kit.State(
            joined.PlayerNetId,
            1,
            0,
            1,
            false,
            new ComponentBlob { ComponentId = 1, Data = new byte[4097] },
            new ComponentBlob { ComponentId = 2, Data = [1] }));
        room.Tick(1050);

        var entity = room.Entities[joined.PlayerNetId];
        Assert.Empty(entity.Components);
        Assert.NotNull(entity.Transform);
        // Both drops are TAE8912 for the same Net Id: one log line inside the log window.
        Assert.Equal(1, kit.Logs.Lines.Count(line => line.Message.StartsWith("TAE8912", StringComparison.Ordinal)));
        Assert.Equal(1, kit.Metrics.Sum("toyart.realtime.rejected", "reason=componentTooLarge"));
    }

    private static OwnedUpdate Update(int playerId, uint netId, params ComponentBlob[] blobs) => new()
    {
        ClientSeq = 1,
        PlayerId = playerId,
        Entities =
        [
            new OwnedEntityState
            {
                NetId = netId,
                Transform = new NetTransform { X = 1234, Rotation = Quantization.QuantizeRotation(0, 0, 0, 1) },
                Velocity = new NetVector(),
                Level = "level.test",
                Components = blobs,
            },
        ],
    };

    /// <summary>An OwnedEntityState array with one blob of <paramref name="bytes"/> zero bytes, as plain MessagePack values.</summary>
    private static object[] OwnedState(uint netId, int bytes) =>
    [
        (int)netId,
        new object[] { 0, 0, 0, 0, 0, 0 },
        new object[] { 0, 0, 0 },
        false,
        "level.test",
        "",
        new object[] { new object[] { 1, new byte[bytes] } },
        Array.Empty<object>(),
    ];
}
