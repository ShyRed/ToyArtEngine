using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Persistence;
using ToyArtEngine.Server.Tests.Realtime;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Authority;

/// <summary>
/// Where the M10 Room streams meet (contract §5.3, §8.6, §10.4, §10.5, §11.1): Edit ops create and
/// remove networked Entities, a Level change hands the new Game World's Edit ops and saved inventory
/// to each member after its <c>LevelStart</c>, <c>SaveNow</c> goes through the Room's own writer, and
/// a solo Room that closes with its Player still writes that Player's save.
/// </summary>
public sealed class IntegratedRoomTests
{
    private const string Arena = "level.arena";
    private const string NetCrate = "prefab.net-crate";

    private static AuthorityKit NewKit(RecordingWriter writer) =>
        new(provider: new ServiceCollection().AddSingleton<IPersistenceWriter>(writer).BuildServiceProvider());

    [Fact]
    public async Task ALivePlaceOfANetworkedPrefabSpawnsAServerEntityAndRemoveDespawnsIt()
    {
        await using var kit = NewKit(new RecordingWriter { AutoComplete = true });
        kit.Levels.Prefabs[NetCrate] = new NetworkedSettings(Delegated: true, Transferable: true, Persist: true);
        var (player, client, room, _) = kit.Join();
        kit.Place(room, player, client, 0, 0);

        var stableId = room.EditLayers.Place(NetCrate, new Vector3d(2, 0, 3));
        var decor = room.EditLayers.Place("prefab.rug", new Vector3d(1, 0, 1));
        kit.Tick(room);

        var crate = room.EntityByStableId(stableId);
        Assert.NotNull(crate);
        Assert.True(crate.Transferable && crate.Persist);
        Assert.Null(room.EntityByStableId(decor)); // Not networked: it exists on clients only.
        Assert.Contains(client.Snapshots.SelectMany(snapshot => snapshot.Spawns), spawn => spawn.StableId == stableId);

        Assert.True(room.EditLayers.Remove(stableId));
        kit.Tick(room);
        Assert.Null(room.EntityByStableId(stableId));
        Assert.Contains(client.Snapshots[^1].Despawns, netId => netId == crate.NetId);
    }

    [Fact]
    public async Task ALevelChangeHandsTheNewWorldsOpsAndSavedInventoryToEachMemberAfterItsLevelStart()
    {
        await using var kit = NewKit(new RecordingWriter { AutoComplete = true });
        kit.Levels.Levels[Arena] = AuthorityKit.Level(Arena, [AuthorityKit.SpawnPoint(10, 10)]);
        kit.Levels.Prefabs[NetCrate] = new NetworkedSettings(Delegated: true, Transferable: false, Persist: false);
        kit.Worlds.Worlds[Arena] = new GameWorldData(Arena,
            [new EditOperation(default, 1, EditOpKind.Place, "e-arena-crate", NetCrate, new Vector3d(11, 0, 11), null, new Dictionary<string, byte[]>())], []);
        kit.Saves.Saves["acc-a|" + Arena] = new PlayerSave("acc-a", Arena, Arena, new Vector3d(12, 0, 12), QuaternionD.Identity, [new("marble", 2)], new Dictionary<string, byte[]>());
        var (player, client, room, _) = kit.Join(accountId: "acc-a");
        kit.Place(room, player, client, 0, 0);
        room.GameplayOf(player.PlayerId)!.Inventory.Add("key", 1);
        kit.Tick(room);

        Assert.Null(room.TryChangeLevel(player.PlayerId, Arena, LevelChangeReason.Change, null));
        await kit.TickUntilAsync(room, () => client.Messages.OfType<LevelChange>().Any());
        Assert.NotNull(room.EntityByStableId("e-arena-crate"));
        var change = client.Messages.OfType<LevelChange>().Single();
        kit.Tick(room, 2);
        Assert.DoesNotContain(client.Messages.OfType<EditOps>(), message => message.WorldId == Arena); // Not before LevelStart.

        RoomManager.PostToRoom(player, new LevelReadyCommand(player, client, change.ChangeId, Arena));
        await kit.TickUntilAsync(room, () => client.Messages.OfType<LevelStart>().Any());

        var messages = client.Messages.ToList();
        var start = messages.FindIndex(message => message is LevelStart);
        var ops = messages.FindIndex(message => message is EditOps { Full: true } editOps && editOps.WorldId == Arena);
        Assert.True(ops > start, "EditOps{full} of the new Game World follows LevelStart.");
        Assert.Contains(((EditOps)messages[ops]).Ops, op => op.StableId == "e-arena-crate");
        var start12 = Quantization.DequantizePosition(((LevelStart)messages[start]).Spawn!, 64);
        Assert.Equal(12, Math.Round(start12.X, 2)); // The Player save of the new Game World places it.
        var inventory = room.GameplayOf(player.PlayerId)!.Inventory;
        Assert.Equal((2, 0), (inventory.Count("marble"), inventory.Count("key")));
        var sent = messages.Skip(start).OfType<GameEvent>().Last(message => message.EventTag == EngineActions.InventoryChanged.Tag);
        Assert.Contains(EngineActions.InventoryChanged.Payload.Decode(sent.Payload).Slots, slot => slot.ItemId == "marble" && slot.Count == 2);
    }

    [Fact]
    public async Task SaveNowGoesThroughTheRoomsWriterAndAnswersAfterTheCommit()
    {
        var writer = new RecordingWriter { AutoComplete = true };
        await using var kit = NewKit(writer);
        var (player, client, room, _) = kit.Join(accountId: "acc-a");
        kit.Place(room, player, client, 3, 4);

        RoomManager.PostToRoom(player, new GameActionCommand(player, client, new GameAction
        {
            RequestId = 7,
            ActionTag = EngineActions.SaveNow.Tag,
            Payload = EngineActions.SaveNow.Request.Encode(new SaveNowRequest()),
        }));
        await kit.TickUntilAsync(room, () => client.Messages.OfType<GameActionResult>().Any());

        Assert.True(client.Messages.OfType<GameActionResult>().Single().Ok);
        Assert.Contains(client.Messages.OfType<GameEvent>(), message => message.EventTag == EngineActions.Saved.Tag);
        var save = Assert.Single(writer.Batches.SelectMany(batch => batch.Saves));
        Assert.Equal(("acc-a", AuthorityKit.Yard), (save.AccountId, save.WorldId));
    }

    [Fact]
    public async Task ASoloRoomThatClosesWithItsPlayerStillWritesThatPlayersSave()
    {
        var writer = new RecordingWriter { AutoComplete = true };
        await using var kit = NewKit(writer);
        var (player, client, room, _) = kit.Join(accountId: "acc-a");
        kit.Place(room, player, client, 3, 4);

        Assert.NotNull(kit.Kit.Manager.Leave(player, new LeaveRoom { RequestId = 9 })); // Answered at once: the Room closed with the seat.
        Assert.True(room.IsClosed);
        Assert.Empty(writer.Batches);

        kit.Tick(room); // The tick loop's final drain.

        var save = Assert.Single(writer.Batches.SelectMany(batch => batch.Saves));
        Assert.Equal(("acc-a", 3.0), (save.AccountId, Math.Round(save.Position.X, 2)));
        Assert.Empty(room.Members);
    }
}
