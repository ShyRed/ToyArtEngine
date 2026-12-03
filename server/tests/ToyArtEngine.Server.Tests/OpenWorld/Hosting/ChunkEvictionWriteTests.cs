using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Authority;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Hosting;

/// <summary>
/// M13 contract §11.2, invariant 6: eviction with a failing or slow writer, Chunks wanted again while
/// their records are written, Level Entities and placed Entities that moved, and Rule Handler ops on
/// Chunks that are not loaded.
/// </summary>
public sealed class ChunkEvictionWriteTests
{
    private static readonly ChunkKey Far = new(3, 0);
    private static readonly ChunkKey Beyond = new(4, 0);

    [Fact]
    public async Task AFailedEvictionWriteKeepsTheChunkResidentUntilTheWriterStoresIt()
    {
        var (kit, writer) = Kit();
        await using var _ = kit;
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Authority.Place(room, player, client, 10, 10, OpenWorldKit.World);
        await LoadAsync(kit, room, player, client);
        room.SetBlobs(room.EntityByStableId("e-crate")!, new Dictionary<string, byte[]>(StringComparer.Ordinal) { ["health"] = [9] });
        var changed = room.DumpChunk(Far);

        writer.Failing = true;
        OpenWorldKit.Release(player, Far);
        kit.Authority.Tick(room);
        kit.Authority.Wait(120_000);

        Assert.False(kit.TickUntilEvicted(room, Far)); // Every write fails: the slot and its Entities stay.
        Assert.True(writer.FailedBatches > 0);
        Assert.NotNull(room.EntityByStableId("e-crate"));

        writer.Failing = false;
        Assert.True(kit.TickUntilEvicted(room, Far));
        Assert.Null(room.EntityByStableId("e-crate"));

        await LoadAsync(kit, room, player, client);
        Assert.Equal(changed, room.DumpChunk(Far));
    }

    [Fact]
    public async Task AChunkWantedAgainWhileItsRecordsAreWrittenStaysResident()
    {
        var (kit, writer) = Kit();
        await using var _ = kit;
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Authority.Place(room, player, client, 10, 10, OpenWorldKit.World);
        await LoadAsync(kit, room, player, client);
        room.SetBlobs(room.EntityByStableId("e-crate")!, new Dictionary<string, byte[]>(StringComparer.Ordinal) { ["health"] = [9] });
        var changed = room.DumpChunk(Far);

        writer.Holding = true;
        OpenWorldKit.Release(player, Far);
        kit.Authority.Tick(room);
        kit.Authority.Wait(120_000);
        for (var second = 0; second < 15 && room.ChunkSlots[Far].Eviction != SlotEviction.AwaitingCommit; second++)
        {
            kit.Authority.Tick(room);
            kit.Authority.Wait(1_000);
        }

        Assert.Equal(SlotEviction.AwaitingCommit, room.ChunkSlots[Far].Eviction);
        Assert.True(writer.Held > 0);

        await LoadAsync(kit, room, player, client); // Served from the resident slot: no store read before the write.
        Assert.Equal(SlotEviction.None, room.ChunkSlots[Far].Eviction);
        writer.ReleaseHeld();
        kit.Authority.Tick(room, 3);

        Assert.True(room.ChunkSlots.ContainsKey(Far));
        Assert.Equal(changed, room.DumpChunk(Far));
    }

    [Fact]
    public async Task LevelEntitiesOfAnEvictedChunkComeBackWhenItLoadsAgain()
    {
        var lamp = AuthorityKit.Entity("lamp", (Far.X * 64) + 20, 10, persist: true, prefab: "prefab.lamp");
        var flag = AuthorityKit.Entity("flag", (Far.X * 64) + 30, 12, persist: false, prefab: "prefab.flag");
        var (kit, _) = Kit(level => level with { NetworkedEntities = [lamp, flag] });
        await using var owner = kit;
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Authority.Place(room, player, client, 10, 10, OpenWorldKit.World);
        await LoadAsync(kit, room, player, client);
        Assert.NotNull(room.EntityByStableId("lamp"));

        OpenWorldKit.Release(player, Far);
        kit.Authority.Tick(room);
        kit.Authority.Wait(120_000);
        Assert.True(kit.TickUntilEvicted(room, Far));
        Assert.Null(room.EntityByStableId("lamp"));
        Assert.Null(room.EntityByStableId("flag"));

        await LoadAsync(kit, room, player, client);

        Assert.Equal(Far.X, room.EntityByStableId("lamp")!.Transform!.Value.ChunkX); // Unchanged persist Entity: from the Level document.
        Assert.NotNull(room.EntityByStableId("flag")); // Non-persistent: back in its document state.
    }

    [Fact]
    public async Task APlacedEntityThatMovedToAnotherChunkLoadsWhereItWasStored()
    {
        var (kit, _) = Kit(stateChunk: Beyond);
        await using var owner = kit;
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Authority.Place(room, player, client, 10, 10, OpenWorldKit.World);

        await LoadAsync(kit, room, player, client); // Only its home Chunk loads (its place op); its state is filed under Beyond.

        var crate = room.EntityByStableId("e-crate")!;
        Assert.Equal(Beyond.X, crate.Transform!.Value.ChunkX);
        Assert.Equal(3, crate.Components.Values.Single().Data[0]); // health = 3 from the stored state.
    }

    [Fact]
    public async Task RuleHandlerOpsNeedTheirChunkLoadedAndNeverReuseASeqAfterEviction()
    {
        var (kit, _) = Kit();
        await using var owner = kit;
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Authority.Place(room, player, client, 10, 10, OpenWorldKit.World);
        await kit.SettleAsync(room);

        var unloaded = Assert.Throws<ToyArtException>(() => room.EditLayers.Place("prefab.crate", new Vector3d((Far.X * 64) + 9, 0, 9)));
        Assert.Equal(ToyArtErrorCodes.ChunkNotLoaded, unloaded.Code);

        await LoadAsync(kit, room, player, client);
        OpenWorldKit.Release(player, Far);
        kit.Authority.Tick(room);
        kit.Authority.Wait(120_000);
        Assert.True(kit.TickUntilEvicted(room, Far));
        Assert.Throws<ToyArtException>(() => room.EditLayers.Place("prefab.crate", new Vector3d((Far.X * 64) + 9, 0, 9)));

        await LoadAsync(kit, room, player, client);
        var placed = room.EditLayers.Place("prefab.crate", new Vector3d((Far.X * 64) + 9, 0, 9));

        Assert.Equal(3u, room.EditLayers.All.Single(op => op.StableId == placed).Seq); // After the stored seqs 1 and 2.
    }

    [Fact]
    public async Task AnOpOnAPlacedEntityWhoseHomeChunkNeverLoadedIsRefused()
    {
        var (kit, _) = Kit(stateChunk: new ChunkKey(1, 0));
        await using var owner = kit;
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Authority.Place(room, player, client, 10, 10, OpenWorldKit.World); // (1, 0) loads (ActivationRadius); Far does not.
        await kit.SettleAsync(room);
        Assert.NotNull(room.EntityByStableId("e-crate"));

        var refused = Assert.Throws<ToyArtException>(() => room.EditLayers.Remove("e-crate"));

        Assert.Equal(ToyArtErrorCodes.ChunkNotLoaded, refused.Code);
        Assert.DoesNotContain(room.EditLayers.All, op => op.StableId == "e-crate" && op.Kind == EditOpKind.Remove);
    }

    private static (OpenWorldKit Kit, ControlledWriter Writer) Kit(Func<LevelInfo, LevelInfo>? level = null, ChunkKey? stateChunk = null)
    {
        OpenWorldKit? created = null;
        var writer = new ControlledWriter(() => created!.Authority.Worlds);
        var kit = new OpenWorldKit(level: level, services: (services, _) => services.AddSingleton<IPersistenceWriter>(writer));
        created = kit;
        kit.Authority.Levels.Prefabs["prefab.crate"] = new NetworkedSettings(Delegated: false, Transferable: true, Persist: true);
        var position = new Vector3d((Far.X * 64) + 5, 1, 7);
        var stored = stateChunk is { } chunk ? new Vector3d((chunk.X * 64) + 3, 1, 7) : position with { X = position.X + 1 };
        kit.Authority.Worlds.Worlds[OpenWorldKit.World] = new GameWorldData(
            OpenWorldKit.World,
            [OpenWorldOps.Place(Far, 1, "e-crate", "prefab.crate", position), OpenWorldOps.Terrain(Far, 2, 300, "", 7)],
            [new PersistedEntity("e-crate", "prefab.crate", ChunkKey.FromPosition(stored.X, stored.Z), stored, QuaternionD.Identity, new Dictionary<string, byte[]> { ["health"] = [3] })]);
        return (kit, writer);
    }

    private static async Task LoadAsync(OpenWorldKit kit, Room room, Player player, Realtime.FakeRoomClient client)
    {
        client.Clear();
        OpenWorldKit.Request(player, client, OpenWorldKit.Want(Far.X, Far.Z));
        await kit.Authority.TickUntilAsync(room, () => client.Messages.OfType<ChunkEdits>().Any(edits => edits.ChunkX == Far.X));
    }
}
