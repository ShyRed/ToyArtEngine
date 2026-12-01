using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>
/// M09 contract §8.1, §9.6, review findings: switching Rooms. Owned updates still in flight for the
/// old Room never place the Player Character in the new one, a join superseded by a newer join never
/// answers, and a Room the Player already left sends it no Snapshot or Correction.
/// </summary>
public sealed class RoomSwitchTests
{
    [Fact]
    public async Task UpdatesInFlightForTheOldRoomDoNotPlaceThePlayerInTheNewRoom()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (roomA, joinedA) = kit.QuickJoin(a, ca, level: "level.test");
        RoomTestKit.Post(a, ca, 1, kit.State(joinedA.PlayerNetId, 300, 0, 300));
        roomA.Tick(1050);

        Assert.Null(kit.Manager.QuickJoin(a, ca, new QuickJoin { RequestId = 2, Level = "level.b" }));
        var roomB = a.Room!;
        Assert.NotSame(roomA, roomB);

        // Sent before RoomJoined(B) arrived: A's Net Id (1 in both Rooms), A's position, A's Level or none.
        var stale = kit.State(joinedA.PlayerNetId, 301, 0, 300);
        var staleWithoutLevel = kit.State(joinedA.PlayerNetId, 302, 0, 300);
        staleWithoutLevel.Level = null;
        RoomTestKit.Post(a, ca, 2, stale);
        RoomTestKit.Post(a, ca, 3, staleWithoutLevel);
        roomB.Tick(2000);

        var joinedB = ca.Messages.OfType<RoomJoined>().Last();
        Assert.Equal(roomB.Id, joinedB.Room.RoomId);
        Assert.Equal(joinedA.PlayerNetId, joinedB.PlayerNetId);
        Assert.Null(roomB.Entities[joinedB.PlayerNetId].Transform);
        Assert.DoesNotContain(kit.Logs.Lines, line => line.Message.StartsWith("TAE8906", StringComparison.Ordinal));
        Assert.Equal(0, kit.Metrics.Sum("toyart.realtime.rejected", "reason=notOwner"));

        // The first update after RoomJoined carries B's Net Id and B's Level: it places the Entity.
        var fresh = kit.State(joinedB.PlayerNetId, 2, 0, 2);
        fresh.Level = "level.b";
        RoomTestKit.Post(a, ca, 4, fresh);
        roomB.Tick(2050);

        var entity = roomB.Entities[joinedB.PlayerNetId];
        Assert.Equal(2000, entity.Transform!.Value.X);
        Assert.Equal("level.b", entity.Level);
        Assert.Empty(ca.Messages.OfType<Correction>());
    }

    [Fact]
    public async Task StaleUpdatesNamingAnotherPlayersNetIdAreDroppedWithoutAnAlarm()
    {
        await using var kit = new RoomTestKit();
        var (b, cb) = kit.Connect();
        var (roomB, joinedOther) = kit.QuickJoin(b, cb, level: "level.b");
        var (a, ca) = kit.Connect();
        var (roomA, joinedA) = kit.QuickJoin(a, ca, level: "level.test");
        Assert.Equal(joinedOther.PlayerNetId, joinedA.PlayerNetId);

        Assert.Null(kit.Manager.Join(a, ca, new JoinRoom { RequestId = 2, RoomId = roomB.Id }));
        RoomTestKit.Post(a, ca, 2, kit.State(joinedA.PlayerNetId, 300, 0, 300));
        roomB.Tick(2000);

        Assert.NotSame(roomA, roomB);
        Assert.DoesNotContain(kit.Logs.Lines, line => line.Message.StartsWith("TAE8906", StringComparison.Ordinal));
        Assert.Equal(0, kit.Metrics.Sum("toyart.realtime.rejected", "reason=notOwner"));
    }

    [Fact]
    public async Task ASupersededJoinNeverAnswersAndNeverCreatesAMember()
    {
        await using var kit = new RoomTestKit();
        var (host, hostClient) = kit.Connect();
        var (roomA, _) = kit.QuickJoin(host, hostClient, level: "level.a");
        var (a, ca) = kit.Connect();

        Assert.Null(kit.Manager.Join(a, ca, new JoinRoom { RequestId = 1, RoomId = roomA.Id }));
        Assert.Null(kit.Manager.QuickJoin(a, ca, new QuickJoin { RequestId = 2, Level = "level.b" }));
        var roomB = a.Room!;
        Assert.NotSame(roomA, roomB);

        roomB.Tick(1100);
        roomA.Tick(1100);

        var joined = ca.Single<RoomJoined>();
        Assert.Equal((2u, roomB.Id), (joined.RequestId, joined.Room.RoomId));
        Assert.Equal(joined.PlayerNetId, a.NetId);
        Assert.False(roomA.Members.ContainsKey(a.PlayerId));
        Assert.DoesNotContain(roomA.Entities.Values, entity => entity.OwnerPlayerId == a.PlayerId);
        Assert.Same(roomB, a.Room);
    }

    [Fact]
    public async Task TheOldRoomSendsNoCorrectionOrSnapshotAfterTheSwitch()
    {
        await using var kit = new RoomTestKit();
        var (host, hostClient) = kit.Connect();
        var (roomA, _) = kit.QuickJoin(host, hostClient, level: "level.a");
        var (a, ca) = kit.Connect();
        kit.Manager.Join(a, ca, new JoinRoom { RequestId = 1, RoomId = roomA.Id });
        roomA.Tick(1020);
        var netId = ca.Single<RoomJoined>().PlayerNetId;
        RoomTestKit.Post(a, ca, 1, kit.State(netId, 0, 0, 0));
        roomA.Tick(1050);

        // Already in A's inbox when the Player switches: a 50 m jump A would correct.
        RoomTestKit.Post(a, ca, 2, kit.State(netId, 50, 0, 0));
        Assert.Null(kit.Manager.QuickJoin(a, ca, new QuickJoin { RequestId = 2, Level = "level.b" }));
        var before = ca.Messages.Count;
        roomA.Tick(1100);

        Assert.Equal(before, ca.Messages.Count);
        Assert.False(roomA.Members.ContainsKey(a.PlayerId));
    }
}
