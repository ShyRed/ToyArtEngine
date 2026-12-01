using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>
/// M09 contract §9.6, review finding: each Account adds at most 64 entries to a Room's Component name
/// table over the Room's life, so one member cannot fill the table by joining again.
/// </summary>
public sealed class ComponentNameLimitTests
{
    [Fact]
    public async Task RejoiningTheSameRoomAddsAtMost64NamesPerAccount()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (room, _) = kit.QuickJoin(a, ca, components: Names("first", 64));

        for (var round = 0; round < 10; round++)
        {
            kit.Manager.Join(a, ca, new JoinRoom { RequestId = (uint)round + 2, RoomId = room.Id, Components = Names($"round{round}x", 64) });
            room.Tick(1100 + round);
        }

        Assert.Equal(Room.MaxNamesPerAccount, room.ComponentNames.Count);
        Assert.Null(room.ComponentNames.IdOf("round0x0"));
    }

    [Fact]
    public async Task LeavingAndJoiningAgainDoesNotResetTheCap()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (keeper, keeperClient) = kit.Connect();
        var (room, _) = kit.QuickJoin(a, ca, components: Names("first", 64));
        kit.Manager.Join(keeper, keeperClient, new JoinRoom { RequestId = 1, RoomId = room.Id });
        room.Tick(1010);

        for (var round = 0; round < 10; round++)
        {
            kit.Manager.Leave(a, new LeaveRoom { RequestId = 1 });
            room.Tick(1100 + (round * 2));
            Assert.Null(kit.Manager.Join(a, ca, new JoinRoom { RequestId = 2, RoomId = room.Id, Components = Names($"round{round}x", 64) }));
            room.Tick(1101 + (round * 2));
        }

        Assert.Equal(Room.MaxNamesPerAccount, room.ComponentNames.Count);
    }

    [Fact]
    public async Task ALaterPlayerStillGetsItsNamesIntoTheTable()
    {
        await using var kit = new RoomTestKit();
        var (a, ca) = kit.Connect();
        var (b, cb) = kit.Connect();
        var (room, _) = kit.QuickJoin(a, ca, components: Names("first", 64));
        for (var round = 0; round < 10; round++)
        {
            kit.Manager.Join(a, ca, new JoinRoom { RequestId = 2, RoomId = room.Id, Components = Names($"round{round}x", 64) });
        }

        kit.Manager.Join(b, cb, new JoinRoom { RequestId = 3, RoomId = room.Id, Components = ["toyBadge", "first0"] });
        room.Tick(1100);

        Assert.Equal(65, room.ComponentNames.IdOf("toyBadge"));
        Assert.Equal(1, room.ComponentNames.IdOf("first0"));
        var joined = cb.Single<RoomJoined>();
        Assert.Contains(joined.ComponentNames, entry => entry.Name == "toyBadge");
    }

    private static string[] Names(string prefix, int count) =>
        [.. Enumerable.Range(0, count).Select(index => $"{prefix}{index}")];
}
