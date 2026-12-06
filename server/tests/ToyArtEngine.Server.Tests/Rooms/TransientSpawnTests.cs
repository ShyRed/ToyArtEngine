using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Tests.Gameplay;
using Xunit;

namespace ToyArtEngine.Server.Tests.RoomKit;

/// <summary>
/// M16 contract §18.4: <c>IRoomEntities.Spawn</c> creates a transient networked Entity with a Stable ID
/// of its own that is never persisted; <c>Despawn</c> removes any networked Entity but a Player
/// Character; <c>IInventory.CanAdd</c> answers without changing the inventory.
/// </summary>
public sealed class TransientSpawnTests
{
    private const long FlushMs = 10_000;

    [Fact]
    public async Task ASpawnIsPlacedAtOnceWithItsOwnStableIdAndOptions()
    {
        await using var kit = new KitTestKit();
        var (player, _, room) = await kit.JoinAsync();
        uint first;
        uint second;
        using (room.EnterRoomThread())
        {
            first = room.GameRoom.Entities.Spawn("prefab.slime", new Vector3d(1, 0, 2));
            second = room.GameRoom.Entities.Spawn("prefab.slime", new Vector3d(3, 0, 4), new QuaternionD(0, 1, 0, 0), new SpawnOptions(Delegated: false, Transferable: true, StableIdPrefix: "slime"));
        }

        var a = room.Entities[first];
        var b = room.Entities[second];
        Assert.Equal(("t-1", true, false, false), (a.StableId, a.Delegated, a.Transferable, a.Persist));
        Assert.Equal(("slime-2", false, true), (b.StableId, b.Delegated, b.Transferable));
        Assert.True(a.Transient && b.Transient);
        Assert.Equal(2, room.PositionOf(a)!.Value.Z, 3);
        kit.Tick(room);
        Assert.Equal(player.PlayerId, room.Entities[first].OwnerPlayerId); // Delegated to the only Player.

        room.Tick(kit.NowMs + FlushMs + 100);
        Assert.DoesNotContain(kit.Writer.Batches.SelectMany(batch => batch.Entities), entity => entity.StableId is "t-1" or "slime-2");
    }

    [Fact]
    public async Task APrefixThatMakesNoValidStableIdIsRefused()
    {
        await using var kit = new KitTestKit();
        var (_, _, room) = await kit.JoinAsync();
        using (room.EnterRoomThread())
        {
            Assert.Throws<ArgumentException>(() => room.GameRoom.Entities.Spawn("prefab.slime", default, options: new SpawnOptions(StableIdPrefix: "Slime")));
            Assert.Throws<ArgumentException>(() => room.GameRoom.Entities.Spawn("", default));
        }
    }

    [Fact]
    public async Task DespawnRemovesEntitiesButNeverAPlayerCharacter()
    {
        await using var kit = new KitTestKit();
        kit.Level([KitTestKit.Entity("crate", 1, 1)]);
        var (player, _, room) = await kit.JoinAsync();
        var crate = KitTestKit.NetIdOf(room, "crate");
        using (room.EnterRoomThread())
        {
            var slime = room.GameRoom.Entities.Spawn("prefab.slime", default);
            Assert.True(room.GameRoom.Entities.Despawn(slime));
            Assert.True(room.GameRoom.Entities.Despawn(crate));
            Assert.False(room.GameRoom.Entities.Despawn(crate));
            Assert.False(room.GameRoom.Entities.Despawn(player.NetId));
            Assert.False(room.GameRoom.Entities.Despawn(9999));
        }

        Assert.Equal([player.NetId], room.Entities.Keys);
    }

    [Fact]
    public async Task CanAddCountsStackRoomAndEmptySlotsWithoutChangingTheInventory()
    {
        await using var kit = new KitTestKit(configure: options =>
        {
            options.Inventory.Slots = 2;
            options.Inventory.DefaultMaxStack = 10;
        });
        var (_, _, room) = await kit.JoinAsync();
        using (room.EnterRoomThread())
        {
            var inventory = room.GameRoom.Players[0].Inventory;
            inventory.Add("acorn", 7);
            Assert.True(inventory.CanAdd("acorn", 13)); // 3 on the stack + 10 in the empty slot.
            Assert.False(inventory.CanAdd("acorn", 14));
            Assert.True(inventory.CanAdd("pebble", 10));
            Assert.False(inventory.CanAdd("pebble", 11));
            Assert.True(inventory.CanAdd("pebble", 0));
            Assert.Equal(7, inventory.Count("acorn"));
        }
    }
}
