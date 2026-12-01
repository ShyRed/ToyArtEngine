using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>
/// M09 contract §9.6–§9.8, review findings: an Entity holds at most 64 Components (the Snapshot
/// schema's item limit), TAE8912 is log-limited like TAE8906, a Net Id repeated in one owned update
/// applies once, and a Snapshot that breaks the schema never becomes a baseline.
/// </summary>
public sealed class ComponentLimitTests
{
    [Fact]
    public async Task AnEntityHoldsAtMost64ComponentsAndItsSnapshotStaysValid()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();
        var (room, joined) = kit.QuickJoin(a, ca, components: Names("alpha", 0, 64));
        kit.Manager.Join(b, cb, new JoinRoom { RequestId = 2, RoomId = room.Id, Components = Names("beta", 0, 1) });
        room.Tick(1020);
        Assert.Equal(65, room.ComponentNames.Count);

        var blobs = Enumerable.Range(1, 65).Select(id => new ComponentBlob { ComponentId = id, Data = [(byte)id] }).ToArray();
        RoomTestKit.Post(a, ca, 1, kit.State(joined.PlayerNetId, 1, 0, 1, false, blobs[..64]));
        RoomTestKit.Post(a, ca, 2, kit.State(joined.PlayerNetId, 1, 0, 1, false, blobs[64..]));
        room.Tick(1050);

        var entity = room.Entities[joined.PlayerNetId];
        Assert.Equal(64, entity.Components.Count);
        Assert.False(entity.Components.ContainsKey(65));
        var rejected = Assert.Single(kit.Logs.Lines, line => line.Message.StartsWith("TAE8912", StringComparison.Ordinal));
        Assert.Contains("already holds 64 Components", rejected.Message, StringComparison.Ordinal);
        Assert.Equal(1, kit.Metrics.Sum("toyart.realtime.rejected", "reason=tooManyComponents"));

        var spawn = cb.Snapshots.SelectMany(snapshot => snapshot.Spawns).Single(candidate => candidate.NetId == joined.PlayerNetId);
        Assert.Equal(64, spawn.Components.Length);
        Assert.All(cb.Snapshots, snapshot => Assert.Null(ProtocolValidation.Validate(snapshot)));
    }

    [Fact]
    public async Task AStoredComponentCanStillChangeAtTheCap()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (room, joined) = kit.QuickJoin(a, ca, components: Names("alpha", 0, 64));
        var blobs = Enumerable.Range(1, 64).Select(id => new ComponentBlob { ComponentId = id, Data = [1] }).ToArray();
        RoomTestKit.Post(a, ca, 1, kit.State(joined.PlayerNetId, 1, 0, 1, false, blobs));
        room.Tick(1050);

        RoomTestKit.Post(a, ca, 2, kit.State(joined.PlayerNetId, 1, 0, 1, false, new ComponentBlob { ComponentId = 7, Data = [2] }));
        room.Tick(1100);

        Assert.Equal([2], room.Entities[joined.PlayerNetId].Components[7].Data);
        Assert.DoesNotContain(kit.Logs.Lines, line => line.Message.StartsWith("TAE8912", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ARepeatedNetIdFloodLogsTae8912OnceAndAppliesOnce()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (room, joined) = kit.QuickJoin(a, ca);
        RoomTestKit.Post(a, ca, 1, kit.State(joined.PlayerNetId, 1, 0, 1));
        room.Tick(1050);

        var unknown = Enumerable.Range(1000, 64).Select(id => new ComponentBlob { ComponentId = id, Data = [1] }).ToArray();
        for (var seq = 2u; seq < 6; seq++)
        {
            // 100 m away: each applied state would be corrected, so Corrections count the applications.
            var states = Enumerable.Range(0, 32).Select(_ => kit.State(joined.PlayerNetId, 101, 0, 1, false, unknown)).ToArray();
            RoomTestKit.Post(a, ca, seq, states);
        }

        room.Tick(1100);

        Assert.Equal(4, ca.Messages.OfType<Correction>().Count());

        // Corrections skip the blobs; a placed update at the same spot carries them.
        for (var seq = 6u; seq < 10; seq++)
        {
            var states = Enumerable.Range(0, 32).Select(_ => kit.State(joined.PlayerNetId, 1, 0, 1, false, unknown)).ToArray();
            RoomTestKit.Post(a, ca, seq, states);
        }

        room.Tick(1200);
        Assert.Single(kit.Logs.Lines, line => line.Message.StartsWith("TAE8912", StringComparison.Ordinal));
        Assert.Empty(room.Entities[joined.PlayerNetId].Components);
    }

    [Fact]
    public async Task ASnapshotThatBreaksTheSchemaIsNotSentAndNotCommitted()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();
        var (room, joined) = kit.QuickJoin(a, ca);
        kit.Manager.Join(b, cb, new JoinRoom { RequestId = 2, RoomId = room.Id });
        RoomTestKit.Post(a, ca, 1, kit.State(joined.PlayerNetId, 1, 0, 1));
        room.Tick(1050);
        var member = room.Members[b.PlayerId];
        Assert.True(member.Baseline.ContainsKey(joined.PlayerNetId));

        // Bypass StoreBlob's cap: 65 blobs make an EntityUpdate the schema refuses.
        var entity = room.Entities[joined.PlayerNetId];
        for (var id = 1; id <= 65; id++)
        {
            entity.Components[id] = new ComponentState([1], room.ServerTick);
        }

        var before = cb.Snapshots.Count;
        room.Tick(1100);

        Assert.Equal(before, cb.Snapshots.Count);
        Assert.True(member.NeedsFull);
        Assert.Empty(member.Baseline);
        Assert.Contains(kit.Logs.Lines, line => line.Message.Contains("Snapshot for connection", StringComparison.Ordinal));

        // Once the store is valid again, the member gets a full Snapshot.
        entity.Components.Remove(65);
        room.Tick(1150);
        Assert.True(cb.LastSnapshot.Full);
        Assert.Null(ProtocolValidation.Validate(cb.LastSnapshot));
    }

    private static string[] Names(string prefix, int from, int count) =>
        [.. Enumerable.Range(from, count).Select(index => $"{prefix}{index}")];
}
