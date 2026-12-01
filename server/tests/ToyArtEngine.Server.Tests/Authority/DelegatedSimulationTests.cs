using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;
using Xunit;

namespace ToyArtEngine.Server.Tests.Authority;

/// <summary>
/// M10 contract §6.3 (NET-25, exit criterion 4): a delegated NPC goes to the member with the lowest
/// reported RTT; when that member drops, another member takes over in the same Tick (well within 1 s).
/// </summary>
public sealed class DelegatedSimulationTests
{
    private static readonly ToyArtEngine.Server.World.LevelInfo NpcLevel = AuthorityKit.Level(entities: [AuthorityKit.Entity("npc", 3, 3, delegated: true, transferable: false)]);

    [Fact]
    public async Task TheLowestRttMemberSimulatesTheNpcAndAnotherTakesOverInTheTickItDrops()
    {
        await using var kit = new AuthorityKit(NpcLevel);
        var (a, clientA, room, _) = kit.Join();
        var (b, clientB, _, _) = kit.Join();
        var (c, clientC, _, _) = kit.Join();
        RoomManager.PostToRoom(a, new PingCommand(a, 80));
        RoomManager.PostToRoom(b, new PingCommand(b, 30));
        RoomManager.PostToRoom(c, new PingCommand(c, 0)); // Unknown: ranks after every known value.
        AuthorityKit.Post(a, clientA, kit.State(a.NetId, 0, 0));
        AuthorityKit.Post(b, clientB, kit.State(b.NetId, 2, 0));
        AuthorityKit.Post(c, clientC, kit.State(c.NetId, 4, 0));
        kit.Tick(room);

        var npc = AuthorityKit.NetIdOf(room, "npc");
        Assert.Equal(b.PlayerId, room.Entities[npc].OwnerPlayerId);
        var assigned = clientB.Messages.OfType<OwnershipChanged>().Single();
        Assert.Equal((0u, true, OwnershipReason.Delegated), (assigned.RequestId, assigned.Granted, assigned.Reason));
        Assert.NotNull(assigned.State);
        Assert.Empty(clientA.Messages.OfType<OwnershipChanged>());
        Assert.Equal(1, kit.Kit.Metrics.Sum("toyart.realtime.delegations"));

        RoomManager.OnDisconnected(b, clientB);
        kit.Tick(room);

        Assert.Equal(a.PlayerId, room.Entities[npc].OwnerPlayerId);
        var takeover = clientA.Messages.OfType<OwnershipChanged>().Single();
        Assert.Equal(OwnershipReason.OwnerLeft, takeover.Reason);
        Assert.True(takeover.Granted);
        kit.Tick(room);
        Assert.Contains(clientC.Snapshots.SelectMany(snapshot => snapshot.Updates), update => update.NetId == npc && update.Owner == a.PlayerId);
    }

    [Fact]
    public async Task AssignmentsStayWhenABetterMemberJoinsAndTheNpcIsDormantWithoutCandidates()
    {
        await using var kit = new AuthorityKit(NpcLevel);
        var (a, clientA, room, _) = kit.Join();
        kit.Tick(room);
        var npc = AuthorityKit.NetIdOf(room, "npc");
        Assert.Equal(0, room.Entities[npc].OwnerPlayerId); // A is unplaced: dormant.

        RoomManager.PostToRoom(a, new PingCommand(a, 200));
        kit.Place(room, a, clientA, 0, 0);
        Assert.Equal(a.PlayerId, room.Entities[npc].OwnerPlayerId);

        var (b, clientB, _, _) = kit.Join();
        RoomManager.PostToRoom(b, new PingCommand(b, 10));
        kit.Place(room, b, clientB, 1, 0);
        Assert.Equal(a.PlayerId, room.Entities[npc].OwnerPlayerId);

        RoomManager.OnDisconnected(a, clientA);
        RoomManager.OnDisconnected(b, clientB);
        kit.Tick(room);
        Assert.Equal(0, room.Entities[npc].OwnerPlayerId);
        Assert.Empty(clientB.Messages.OfType<OwnershipChanged>());
    }

    [Fact]
    public async Task TiesGoToTheLowestPlayerIdAndServerSimulatedEntitiesAreNeverDelegated()
    {
        await using var kit = new AuthorityKit(AuthorityKit.Level(entities:
        [
            AuthorityKit.Entity("npc", 3, 3, delegated: true, transferable: false),
            AuthorityKit.Entity("door", 3, 4, delegated: false, transferable: false),
        ]));
        var (a, clientA, room, _) = kit.Join();
        var (b, clientB, _, _) = kit.Join();
        RoomManager.PostToRoom(a, new PingCommand(a, 50));
        RoomManager.PostToRoom(b, new PingCommand(b, 50));
        AuthorityKit.Post(b, clientB, kit.State(b.NetId, 2, 0));
        AuthorityKit.Post(a, clientA, kit.State(a.NetId, 0, 0));
        kit.Tick(room);

        Assert.Equal(Math.Min(a.PlayerId, b.PlayerId), room.Entities[AuthorityKit.NetIdOf(room, "npc")].OwnerPlayerId);
        Assert.Equal(0, room.Entities[AuthorityKit.NetIdOf(room, "door")].OwnerPlayerId);
    }

}
