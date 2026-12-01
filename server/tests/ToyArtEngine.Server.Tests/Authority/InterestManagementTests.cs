using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Realtime;
using Xunit;

namespace ToyArtEngine.Server.Tests.Authority;

/// <summary>
/// M10 contract §7.1 (NET-11, ADR 0076, exit criterion 7): a 5 × 5 Chunk world; each member gets only
/// the Entities within two Chunks (Chebyshev) of its Player Character, far ones every second Tick,
/// leaving relevance despawns, owner changes are never delayed, and <c>Interest:Enabled = false</c>
/// restores M09.
/// </summary>
public sealed class InterestManagementTests
{
    private const double Chunk = 64;

    /// <summary>One transferable box at the centre of each of the 5 × 5 Chunks, Stable IDs "box-x-z".</summary>
    private static ToyArtEngine.Server.World.LevelInfo Grid() => AuthorityKit.Level(entities:
        [.. from x in Enumerable.Range(0, 5)
            from z in Enumerable.Range(0, 5)
            select AuthorityKit.Entity($"box-{x}-{z}", Centre(x), Centre(z))]);

    private static double Centre(int chunk) => (chunk * Chunk) + 32;

    private static IEnumerable<uint> SpawnedNetIds(FakeRoomClient client) => client.Snapshots.SelectMany(snapshot => snapshot.Spawns).Select(spawn => spawn.NetId);

    [Fact]
    public async Task AMemberThreeChunksAwayReceivesNoSpawnsOrUpdatesOfIt()
    {
        await using var kit = new AuthorityKit(Grid());
        var (a, clientA, room, _) = kit.Join();
        var (b, clientB, _, _) = kit.Join();
        kit.Place(room, a, clientA, Centre(0), Centre(0));
        kit.Place(room, b, clientB, Centre(3), Centre(0));
        for (var step = 1; step <= 10; step++)
        {
            AuthorityKit.Post(a, clientA, kit.State(a.NetId, Centre(0) + (step * 0.1), Centre(0)));
            kit.Tick(room);
        }

        Assert.DoesNotContain(a.NetId, SpawnedNetIds(clientB));
        Assert.DoesNotContain(clientB.Snapshots.SelectMany(snapshot => snapshot.Updates), update => update.NetId == a.NetId);
        Assert.DoesNotContain(b.NetId, SpawnedNetIds(clientA));

        var seenByA = clientA.Snapshots.SelectMany(snapshot => snapshot.Spawns).Select(spawn => spawn.StableId).Where(id => id.Length > 0).ToHashSet();
        var expected = from x in Enumerable.Range(0, 3) from z in Enumerable.Range(0, 3) select $"box-{x}-{z}";
        Assert.Equal(expected.Order(), seenByA.Order());
        Assert.True(kit.Kit.Metrics.Count("toyart.realtime.interest.relevant") > 0);
    }

    [Fact]
    public async Task FarEntitiesUpdateEverySecondTickAndNearOnesEveryTick()
    {
        await using var kit = new AuthorityKit(Grid());
        var (a, clientA, room, _) = kit.Join();
        var (near, clientNear, _, _) = kit.Join();
        var (far, clientFar, _, _) = kit.Join();
        kit.Place(room, a, clientA, Centre(0), Centre(0));
        kit.Place(room, near, clientNear, Centre(1), Centre(0));
        kit.Place(room, far, clientFar, Centre(2), Centre(0));
        clientA.Clear();
        for (var step = 1; step <= 6; step++)
        {
            AuthorityKit.Post(near, clientNear, kit.State(near.NetId, Centre(1) + (step * 0.1), Centre(0)));
            AuthorityKit.Post(far, clientFar, kit.State(far.NetId, Centre(2) + (step * 0.1), Centre(0)));
            kit.Tick(room);
        }

        var snapshots = clientA.Snapshots;
        Assert.Equal(6, snapshots.Count(snapshot => snapshot.Updates.Any(update => update.NetId == near.NetId)));
        var farTicks = snapshots.Where(snapshot => snapshot.Updates.Any(update => update.NetId == far.NetId)).Select(snapshot => snapshot.ServerTick).ToList();
        Assert.Equal(3, farTicks.Count);
        Assert.All(farTicks, tick => Assert.Equal(0u, tick % 2));
    }

    [Fact]
    public async Task LeavingRelevanceDespawnsAndComingBackSpawnsAgain()
    {
        await using var kit = new AuthorityKit(Grid());
        var (a, clientA, room, _) = kit.Join();
        var (b, clientB, _, _) = kit.Join();
        kit.Place(room, a, clientA, Centre(0), Centre(0));
        kit.Place(room, b, clientB, Centre(1), Centre(1));
        Assert.Contains(b.NetId, SpawnedNetIds(clientA));

        clientA.Clear();
        AuthorityKit.Post(b, clientB, kit.State(b.NetId, Centre(4), Centre(4), teleport: true));
        kit.Tick(room);
        Assert.Contains(b.NetId, clientA.LastSnapshot.Despawns);
        Assert.Contains(AuthorityKit.NetIdOf(room, "box-0-0"), clientB.LastSnapshot.Despawns);

        kit.Wait(2000);
        AuthorityKit.Post(b, clientB, kit.State(b.NetId, Centre(1), Centre(1), teleport: true));
        kit.Tick(room);
        Assert.Contains(clientA.LastSnapshot.Spawns, spawn => spawn.NetId == b.NetId);
    }

    [Fact]
    public async Task AnOwnerChangeOfAFarEntityIsNotDelayed()
    {
        await using var kit = new AuthorityKit(Grid());
        var (a, clientA, room, _) = kit.Join();
        var (c, clientC, _, _) = kit.Join();
        kit.Place(room, a, clientA, Centre(0), Centre(0));
        kit.Place(room, c, clientC, Centre(2) + 1, Centre(0));
        var box = AuthorityKit.NetIdOf(room, "box-2-0");
        if (room.ServerTick % 2 == 0)
        {
            kit.Tick(room); // The request lands in a Tick without the far tier.
        }

        AuthorityKit.Ownership(c, clientC, 1, box);
        kit.Tick(room);

        Assert.Equal(1u, clientA.LastSnapshot.ServerTick % 2);
        Assert.Contains(clientA.LastSnapshot.Updates, update => update.NetId == box && update.Owner == c.PlayerId);
    }

    [Fact]
    public async Task WithInterestDisabledEveryoneGetsEverything()
    {
        await using var kit = new AuthorityKit(Grid(), options => options.Realtime.Interest.Enabled = false);
        var (a, clientA, room, _) = kit.Join();
        var (b, clientB, _, _) = kit.Join();
        kit.Place(room, a, clientA, Centre(0), Centre(0));
        kit.Place(room, b, clientB, Centre(4), Centre(4));

        Assert.Contains(a.NetId, SpawnedNetIds(clientB));
        Assert.Equal(25, clientB.Snapshots.SelectMany(snapshot => snapshot.Spawns).Count(spawn => spawn.StableId.Length > 0));
    }

    [Fact]
    public async Task TheChunkIndexFollowsTheStore()
    {
        await using var kit = new AuthorityKit(Grid());
        var (a, clientA, room, _) = kit.Join();
        kit.Join(); // Stays, so the Room stays open when A leaves.
        kit.Place(room, a, clientA, Centre(0), Centre(0));
        Assert.Equal(25, room.ChunkIndex.ChunkCount);
        Assert.Equal(2, room.ChunkIndex.In(ChunkIndex.IdOf(0, 0)).Count);

        kit.Kit.Manager.Leave(a, new LeaveRoom { RequestId = 1 });
        kit.Tick(room);
        Assert.Single(room.ChunkIndex.In(ChunkIndex.IdOf(0, 0)));
        Assert.Equal(ChunkIndex.None, ChunkIndex.IdOf(int.MaxValue, 0));
    }
}
