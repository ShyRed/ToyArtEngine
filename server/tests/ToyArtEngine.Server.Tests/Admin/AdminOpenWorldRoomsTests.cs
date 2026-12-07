using ToyArtEngine.Protocol;
using ToyArtEngine.Server.OpenWorld;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.OpenWorld.Hosting;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Admin;

/// <summary>SRV-18, M17 contract §7.2 and §8: an Open World Room in the admin Room reads, the Room gauge and a kick.</summary>
public sealed class AdminOpenWorldRoomsTests
{
    private static readonly ChunkKey Far = new(3, 0);

    [Fact]
    public async Task AnOpenWorldRoomIsListedAndCountedAsOpenWorld()
    {
        await using var kit = new OpenWorldKit();
        var (_, _, room, _) = kit.Authority.Join(OpenWorldKit.World);
        var manager = kit.Authority.Kit.Manager;

        var listing = manager.SnapshotAsync(TestContext.Current.CancellationToken);
        var detail = manager.SnapshotAsync(room.Id, TestContext.Current.CancellationToken);
        kit.Authority.Tick(room);
        var listed = Assert.Single(await listing);
        var read = await detail;

        Assert.True(listed.OpenWorld);
        Assert.Equal("openWorld", RoomManager.KindName(listed.OpenWorld));
        Assert.True(read!.OpenWorld);
        Assert.True(read.Responding);
        Assert.Single(read.Members);
        Assert.Equal([new KeyValuePair<string, int>("openWorld", 1)], manager.CountByKind());
    }

    [Fact]
    public async Task AKickInAnOpenWorldRoomDropsThePlayersChunkSubscriptions()
    {
        await using var kit = new OpenWorldKit();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Authority.Place(room, player, client, 10, 10, OpenWorldKit.World);
        OpenWorldKit.Request(player, client, OpenWorldKit.Want(Far.X, Far.Z));
        await kit.SettleAsync(room);
        kit.Authority.Tick(room);
        Assert.Equal(OpenWorldChunkState.Active, room.ChunkSlots[Far].State);

        var kick = kit.Authority.Kit.Manager.KickAsync(room.Id, player.PlayerId, "Be nice.", TestContext.Current.CancellationToken);
        kit.Authority.Tick(room);
        var outcome = await kick;
        kit.Authority.Tick(room);

        Assert.Equal(player.PlayerId, outcome!.PlayerId);
        Assert.Equal(DisconnectReason.Kicked, client.DisconnectedWith);
        Assert.True(player.IsExpired);
        Assert.Null(player.Room);
        Assert.Equal(OpenWorldChunkState.Idle, room.ChunkSlots[Far].State); // The Open World leave hook ran: no subscriber is left.
    }
}
