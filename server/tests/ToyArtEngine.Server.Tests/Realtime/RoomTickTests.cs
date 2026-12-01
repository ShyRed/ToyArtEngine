using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>SRV-05, NET-18, M09 contract §8.2, §9.5–§9.7: deterministic Ticks and per-connection delta Snapshots.</summary>
public sealed class RoomTickTests
{
    [Fact]
    public async Task EveryTickSendsEachConnectedMemberOneSnapshotAndBumpsTheTick()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (room, joined) = kit.QuickJoin(a, ca, nowMs: 5000);

        room.Tick(5050);
        room.Tick(5100);

        Assert.Equal(0u, joined.ServerTick);
        Assert.Equal(3u, room.ServerTick);
        Assert.Equal([0u, 1u, 2u], ca.Snapshots.Select(snapshot => snapshot.ServerTick));
        Assert.Equal([5000L, 5050L, 5100L], ca.Snapshots.Select(snapshot => snapshot.ServerTimeMs));
        Assert.All(ca.Snapshots, snapshot => Assert.Equal(1, snapshot.Players));
        Assert.True(ca.Snapshots[0].Full);
        Assert.False(ca.Snapshots[1].Full);
        Assert.Empty(ca.Snapshots[1].Spawns);
        Assert.Empty(ca.Snapshots[1].Updates);
        Assert.IsType<RoomJoined>(ca.Messages[0]);
    }

    [Fact]
    public async Task AnUnplacedPlayerCharacterIsNotSentUntilItsFirstUpdate()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();
        var (room, joinedA) = kit.QuickJoin(a, ca);
        kit.Manager.QuickJoin(b, cb, new QuickJoin { RequestId = 1, Level = "level.test" });
        room.Tick(1050);
        Assert.Empty(cb.LastSnapshot.Spawns);

        RoomTestKit.Post(a, ca, 1, kit.State(joinedA.PlayerNetId, 1, 2, 3));
        room.Tick(1100);

        var spawn = Assert.Single(cb.LastSnapshot.Spawns);
        Assert.Equal(joinedA.PlayerNetId, spawn.NetId);
        Assert.Equal(a.PlayerId, spawn.OwnerPlayerId);
        Assert.Equal("level.test", spawn.Level);
        Assert.Equal(1000, spawn.Transform.X);
        Assert.Equal(2000, spawn.Transform.Y);
        Assert.Equal(3000, spawn.Transform.Z);
    }

    [Fact]
    public async Task AJoinGetsAFullSnapshotWithEveryPlacedEntityButItsOwn()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();
        var (room, joinedA) = kit.QuickJoin(a, ca);
        RoomTestKit.Post(a, ca, 1, kit.State(joinedA.PlayerNetId, 1, 0, 1));
        room.Tick(1050);

        kit.Manager.QuickJoin(b, cb, new QuickJoin { RequestId = 4, Level = "level.test" });
        room.Tick(1100);
        var joinedB = cb.Single<RoomJoined>();
        RoomTestKit.Post(b, cb, 1, kit.State(joinedB.PlayerNetId, 2, 0, 2));
        room.Tick(1150);

        var first = cb.Snapshots[0];
        Assert.True(first.Full);
        Assert.Equal(2, first.Players);
        Assert.Equal(joinedA.PlayerNetId, Assert.Single(first.Spawns).NetId);
        Assert.All(cb.Snapshots, snapshot => Assert.DoesNotContain(snapshot.Spawns, spawn => spawn.NetId == joinedB.PlayerNetId));
        Assert.All(cb.Snapshots, snapshot => Assert.DoesNotContain(snapshot.Updates, update => update.NetId == joinedB.PlayerNetId));
        Assert.Equal(joinedB.PlayerNetId, Assert.Single(ca.LastSnapshot.Spawns).NetId);
        Assert.Equal(2u, joinedB.PlayerNetId);
    }

    [Fact]
    public async Task DeltasCarryOnlyChangedFields()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();
        var (room, joinedA) = kit.QuickJoin(a, ca);
        kit.Manager.QuickJoin(b, cb, new QuickJoin { RequestId = 1, Level = "level.test" });
        RoomTestKit.Post(a, ca, 1, kit.State(joinedA.PlayerNetId, 1, 0, 1));
        room.Tick(1050);

        RoomTestKit.Post(a, ca, 2, kit.State(joinedA.PlayerNetId, 1.5, 0, 1));
        room.Tick(1100);
        var moved = Assert.Single(cb.LastSnapshot.Updates);

        var velocity = kit.State(joinedA.PlayerNetId, 1.5, 0, 1);
        velocity.Velocity = new NetVector { X = 3000 };
        RoomTestKit.Post(a, ca, 3, velocity);
        room.Tick(1150);
        var sped = Assert.Single(cb.LastSnapshot.Updates);

        var level = kit.State(joinedA.PlayerNetId, 1.5, 0, 1);
        level.Velocity = new NetVector { X = 3000 };
        level.Level = "level.other";
        RoomTestKit.Post(a, ca, 4, level);
        room.Tick(1200);
        var relevelled = Assert.Single(cb.LastSnapshot.Updates);

        Assert.Equal(1500, moved.Transform!.X);
        Assert.Null(moved.Velocity);
        Assert.Null(moved.Level);
        Assert.Null(sped.Transform);
        Assert.Equal(3000, sped.Velocity!.X);
        Assert.Null(relevelled.Transform);
        Assert.Null(relevelled.Velocity);
        Assert.Equal("level.other", relevelled.Level);

        room.Tick(1250);
        Assert.Empty(cb.LastSnapshot.Updates);
    }

    [Fact]
    public async Task ALeavingPlayersEntitiesAreDespawned()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();
        var (room, joinedA) = kit.QuickJoin(a, ca);
        kit.Manager.QuickJoin(b, cb, new QuickJoin { RequestId = 1, Level = "level.test" });
        RoomTestKit.Post(a, ca, 1, kit.State(joinedA.PlayerNetId, 1, 0, 1));
        room.Tick(1050);

        kit.Manager.Leave(a, new LeaveRoom { RequestId = 2 });
        room.Tick(1100);
        room.Tick(1150);

        Assert.Equal([joinedA.PlayerNetId], cb.Snapshots[^2].Despawns);
        Assert.Empty(cb.LastSnapshot.Despawns);
        Assert.Equal(1, cb.LastSnapshot.Players);
    }

    [Fact]
    public async Task ComponentNamesAreSentOnceToEveryConnection()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();
        var (room, joinedA) = kit.QuickJoin(a, ca, components: ["characterState"]);

        kit.Manager.QuickJoin(b, cb, new QuickJoin { RequestId = 1, Level = "level.test", Components = ["characterState", "toyBadge", "Bad Name"] });
        room.Tick(1050);
        room.Tick(1100);

        Assert.Equal([(1, "characterState")], joinedA.ComponentNames.Select(entry => (entry.ComponentId, entry.Name)));
        Assert.Equal([(1, "characterState"), (2, "toyBadge")], cb.Single<RoomJoined>().ComponentNames.Select(entry => (entry.ComponentId, entry.Name)));
        Assert.Equal([(2, "toyBadge")], ca.Snapshots[1].ComponentNames.Select(entry => (entry.ComponentId, entry.Name)));
        Assert.Empty(ca.Snapshots[2].ComponentNames);
        Assert.Equal(2, cb.Snapshots[0].ComponentNames.Length); // A full Snapshot carries the whole table.
        Assert.Empty(cb.Snapshots[1].ComponentNames);
        Assert.Contains(kit.Logs.Lines, line => line.Message.Contains("\"Bad Name\"", StringComparison.Ordinal));
    }

    [Fact]
    public async Task BlobsAreSentWhenTheyChangeAndRemovedIdsAreListed()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();
        var (room, joinedA) = kit.QuickJoin(a, ca, components: ["characterState", "toyBadge"]);
        kit.Manager.QuickJoin(b, cb, new QuickJoin { RequestId = 1, Level = "level.test" });
        var netId = joinedA.PlayerNetId;
        RoomTestKit.Post(a, ca, 1, kit.State(netId, 0, 0, 0, false, Blob(1, 1, 2), Blob(2, 7)));
        room.Tick(1050);
        var spawn = Assert.Single(cb.LastSnapshot.Spawns);

        RoomTestKit.Post(a, ca, 2, kit.State(netId, 0, 0, 0, false, Blob(1, 1, 2), Blob(2, 8)));
        room.Tick(1100);
        var changed = Assert.Single(cb.LastSnapshot.Updates);

        var removal = kit.State(netId, 0, 0, 0);
        removal.RemovedComponents = [1];
        RoomTestKit.Post(a, ca, 3, removal);
        room.Tick(1150);
        var removed = Assert.Single(cb.LastSnapshot.Updates);

        Assert.Equal([1, 2], spawn.Components.Select(blob => blob.ComponentId));
        Assert.Equal([2], changed.Components.Select(blob => blob.ComponentId));
        Assert.Equal(new byte[] { 8 }, changed.Components[0].Data);
        Assert.Empty(removed.Components);
        Assert.Equal([1], removed.RemovedComponents);
    }

    [Fact]
    public async Task UpdatesOfUnknownNetIdsAreIgnored()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (room, _) = kit.QuickJoin(a, ca);

        RoomTestKit.Post(a, ca, 1, kit.State(999, 0, 0, 0));
        room.Tick(1050);

        Assert.Single(room.Entities);
        Assert.DoesNotContain(kit.Logs.Lines, line => line.Message.StartsWith("TAE89", StringComparison.Ordinal));
    }

    private static ComponentBlob Blob(int componentId, params byte[] data) => new() { ComponentId = componentId, Data = data };
}
