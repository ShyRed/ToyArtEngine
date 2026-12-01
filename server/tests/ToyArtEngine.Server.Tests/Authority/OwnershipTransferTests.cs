using ToyArtEngine.Protocol;
using Xunit;

namespace ToyArtEngine.Server.Tests.Authority;

/// <summary>
/// M10 contract §6.2 (NET-09, exit criterion 3): ownership requests and releases on the Room thread.
/// Two requests in one Tick grant exactly one; the other is denied (held) and sees the Owner in an
/// <c>EntityUpdate.owner</c> within two Ticks; every denial code; release, idle and leave.
/// </summary>
public sealed class OwnershipTransferTests
{
    private static OwnershipChanged Answer(Realtime.FakeRoomClient client, uint requestId) =>
        client.Messages.OfType<OwnershipChanged>().Single(message => message.RequestId == requestId);

    [Fact]
    public async Task TwoRequestsInOneTickGrantExactlyOneAndTheOtherSeesTheOwnerWithinTwoTicks()
    {
        await using var kit = new AuthorityKit(AuthorityKit.Level(entities: [AuthorityKit.Entity("box", 1, 1)]));
        var (a, clientA, room, _) = kit.Join();
        var (b, clientB, _, _) = kit.Join();
        kit.Place(room, a, clientA, 0, 0);
        kit.Place(room, b, clientB, 2, 0);
        var box = AuthorityKit.NetIdOf(room, "box");
        Assert.Contains(clientB.Snapshots.SelectMany(snapshot => snapshot.Spawns), spawn => spawn.NetId == box && spawn.StableId == "box" && spawn.OwnerPlayerId == 0);
        clientB.Clear();

        AuthorityKit.Ownership(a, clientA, 5, box);
        AuthorityKit.Ownership(b, clientB, 6, box);
        kit.Tick(room);

        var granted = Answer(clientA, 5);
        Assert.True(granted.Granted);
        Assert.Equal(OwnershipReason.Requested, granted.Reason);
        Assert.Equal(a.PlayerId, granted.OwnerPlayerId);
        Assert.NotNull(granted.State);
        var denied = Answer(clientB, 6);
        Assert.False(denied.Granted);
        Assert.Equal(OwnershipReason.Denied, denied.Reason);
        Assert.Equal("TAE8927", denied.Code);
        Assert.Equal(a.PlayerId, room.Entities[box].OwnerPlayerId);
        Assert.Equal(a.PlayerId, room.Entities[box].HeldByPlayerId);

        kit.Tick(room);
        var seen = clientB.Snapshots.SelectMany(snapshot => snapshot.Updates).Where(update => update.NetId == box).ToList();
        Assert.Contains(seen, update => update.Owner == a.PlayerId);
        Assert.Equal(1, kit.Kit.Metrics.Sum("toyart.realtime.ownership", "outcome=granted"));
        Assert.Equal(1, kit.Kit.Metrics.Sum("toyart.realtime.ownership", "outcome=TAE8927"));
    }

    [Fact]
    public async Task EveryDenialHasItsCode()
    {
        await using var kit = new AuthorityKit(AuthorityKit.Level(entities:
        [
            AuthorityKit.Entity("box", 1, 1),
            AuthorityKit.Entity("rock", 1, 0, transferable: false),
            AuthorityKit.Entity("far", 40, 40),
        ]));
        var (a, clientA, room, joinedA) = kit.Join();
        var (b, clientB, _, joinedB) = kit.Join();
        var box = AuthorityKit.NetIdOf(room, "box");

        AuthorityKit.Ownership(a, clientA, 1, box); // A is still unplaced.
        kit.Tick(room);
        Assert.Equal("TAE8928", Answer(clientA, 1).Code);

        kit.Place(room, a, clientA, 0, 0);
        kit.Place(room, b, clientB, 0, 2);
        AuthorityKit.Ownership(a, clientA, 2, AuthorityKit.NetIdOf(room, "rock"));
        AuthorityKit.Ownership(a, clientA, 3, joinedB.PlayerNetId);
        AuthorityKit.Ownership(a, clientA, 4, 999);
        AuthorityKit.Ownership(a, clientA, 5, AuthorityKit.NetIdOf(room, "far"));
        AuthorityKit.Ownership(a, clientA, 6, box);
        AuthorityKit.Ownership(a, clientA, 7, joinedA.PlayerNetId, release: true);
        kit.Tick(room);

        Assert.Equal("TAE8926", Answer(clientA, 2).Code);
        Assert.Equal("TAE8926", Answer(clientA, 3).Code);
        Assert.Equal("TAE8926", Answer(clientA, 4).Code);
        Assert.Equal("TAE8928", Answer(clientA, 5).Code);
        Assert.True(Answer(clientA, 6).Granted);
        Assert.Equal("TAE8930", Answer(clientA, 7).Code);

        AuthorityKit.Ownership(b, clientB, 8, box, release: true); // B does not own it.
        AuthorityKit.Ownership(a, clientA, 9, box); // A asks again: idempotent.
        kit.Tick(room);
        Assert.Equal("TAE8930", Answer(clientB, 8).Code);
        Assert.True(Answer(clientA, 9).Granted);

        AuthorityKit.Ownership(a, clientA, 10, box, release: true);
        AuthorityKit.Ownership(b, clientB, 11, box); // Within 250 ms of the release.
        kit.Tick(room);
        var released = Answer(clientA, 10);
        Assert.True(released.Granted);
        Assert.Equal(OwnershipReason.Released, released.Reason);
        Assert.Equal(0, released.OwnerPlayerId); // A server-simulated box returns to Owner 0.
        Assert.Equal("TAE8929", Answer(clientB, 11).Code);

        kit.Wait(300);
        AuthorityKit.Ownership(b, clientB, 12, box);
        kit.Tick(room);
        Assert.True(Answer(clientB, 12).Granted);
    }

    [Fact]
    public async Task TakingADelegatedEntityRevokesItFromItsDelegateAndAReleaseReturnsItToTheDelegation()
    {
        await using var kit = new AuthorityKit(AuthorityKit.Level(entities: [AuthorityKit.Entity("cart", 1, 1, delegated: true)]));
        var (a, clientA, room, _) = kit.Join();
        var (b, clientB, _, _) = kit.Join();
        kit.Place(room, a, clientA, 0, 0);
        kit.Place(room, b, clientB, 2, 0);
        var cart = AuthorityKit.NetIdOf(room, "cart");
        Assert.Equal(a.PlayerId, room.Entities[cart].OwnerPlayerId); // Delegated to the lowest Player id (no RTT known).

        kit.Wait(300);
        AuthorityKit.Ownership(b, clientB, 1, cart);
        kit.Tick(room);

        Assert.True(Answer(clientB, 1).Granted);
        var revoked = clientA.Messages.OfType<OwnershipChanged>().Single(message => message.Reason == OwnershipReason.Revoked);
        Assert.Equal(0u, revoked.RequestId);
        Assert.Equal(b.PlayerId, revoked.OwnerPlayerId);
        Assert.False(revoked.Granted);

        // B throws it: the owned update in the same Tick applies first, then the release hands the state to the delegate.
        kit.Wait(300);
        var thrown = kit.State(cart, 1.5, 1);
        thrown.Velocity = new NetVector { X = 6000, Y = 0, Z = 0 };
        AuthorityKit.Post(b, clientB, thrown);
        AuthorityKit.Ownership(b, clientB, 2, cart, release: true);
        clientA.Clear();
        kit.Tick(room);

        Assert.Equal(a.PlayerId, Answer(clientB, 2).OwnerPlayerId);
        var assigned = clientA.Messages.OfType<OwnershipChanged>().Single();
        Assert.True(assigned.Granted);
        Assert.Equal(OwnershipReason.Delegated, assigned.Reason);
        Assert.Equal(6000, assigned.State!.Velocity.X);
        Assert.Equal(0, room.Entities[cart].HeldByPlayerId);
    }

    [Fact]
    public async Task AHeldEntityWithoutOwnedStateFor30SecondsIsReleasedAsIdle()
    {
        await using var kit = new AuthorityKit(AuthorityKit.Level(entities: [AuthorityKit.Entity("box", 1, 1)]));
        var (a, clientA, room, _) = kit.Join();
        kit.Place(room, a, clientA, 0, 0);
        var box = AuthorityKit.NetIdOf(room, "box");
        AuthorityKit.Ownership(a, clientA, 1, box);
        kit.Tick(room);

        kit.Wait(29_000);
        kit.Tick(room);
        Assert.Equal(a.PlayerId, room.Entities[box].HeldByPlayerId);

        kit.Wait(1_000);
        kit.Tick(room);
        var idle = clientA.Messages.OfType<OwnershipChanged>().Single(message => message.Reason == OwnershipReason.Idle);
        Assert.Equal(0, idle.OwnerPlayerId);
        Assert.Equal(0, room.Entities[box].OwnerPlayerId);
        Assert.Equal(0, room.Entities[box].HeldByPlayerId);
    }

    [Fact]
    public async Task OwnedStateOfAHeldEntityIsStoredAndKeepsItsLevelAndPrefab()
    {
        await using var kit = new AuthorityKit(AuthorityKit.Level(entities: [AuthorityKit.Entity("box", 1, 1)]));
        var (a, clientA, room, _) = kit.Join();
        kit.Place(room, a, clientA, 0, 0);
        var box = AuthorityKit.NetIdOf(room, "box");
        AuthorityKit.Ownership(a, clientA, 1, box);
        kit.Tick(room);

        var state = kit.State(box, 1.2, 1, level: "level.elsewhere");
        state.Prefab = "prefab.other";
        AuthorityKit.Post(a, clientA, state);
        kit.Tick(room);

        var stored = room.Entities[box];
        Assert.Equal(1200, stored.Transform!.Value.X);
        Assert.Equal(AuthorityKit.Yard, stored.Level);
        Assert.Equal("prefab.crate", stored.Prefab);
    }

    [Fact]
    public async Task ALeavingHolderReleasesAtOnceAndARuleCanSetTheOwner()
    {
        await using var kit = new AuthorityKit(AuthorityKit.Level(entities: [AuthorityKit.Entity("box", 1, 1, delegated: true)]));
        var (a, clientA, room, _) = kit.Join();
        var (b, clientB, _, _) = kit.Join();
        kit.Place(room, a, clientA, 0, 0);
        kit.Place(room, b, clientB, 2, 0);
        var box = AuthorityKit.NetIdOf(room, "box");
        Assert.True(room.SetOwnerByRule(box, b.PlayerId, kit.NowMs));
        Assert.Equal(b.PlayerId, room.Entities[box].OwnerPlayerId);
        Assert.Contains(clientB.Messages.OfType<OwnershipChanged>(), message => message.Granted && message.NetId == box);
        Assert.False(room.SetOwnerByRule(box, 999, kit.NowMs));

        kit.Wait(300);
        AuthorityKit.Ownership(b, clientB, 1, box);
        kit.Tick(room);
        Assert.Equal(b.PlayerId, room.Entities[box].HeldByPlayerId);

        kit.Kit.Manager.Leave(b, new LeaveRoom { RequestId = 2 });
        clientA.Clear();
        kit.Tick(room);

        Assert.Equal(a.PlayerId, room.Entities[box].OwnerPlayerId);
        Assert.Equal(0, room.Entities[box].HeldByPlayerId);
        var assigned = clientA.Messages.OfType<OwnershipChanged>().Single();
        Assert.Equal(OwnershipReason.OwnerLeft, assigned.Reason);
        Assert.Contains(room.Entities.Values, entity => entity.StableId == "box"); // Level Entities stay when their Owner leaves.
    }
}
