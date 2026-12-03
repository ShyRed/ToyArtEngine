using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.OpenWorld;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Hosting;

/// <summary>M13 contract §11.2, §19.1, invariant 6: Idle slots are evicted after <c>ChunkEvictAfter</c> and come back identical.</summary>
public sealed class ChunkEvictionTests
{
    private static readonly ChunkKey Far = new(3, 0);

    [Fact]
    public async Task AnIdleChunkIsEvictedAfter120SecondsAndReactivatesIdentically()
    {
        await using var kit = Kit();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Authority.Place(room, player, client, 10, 10, OpenWorldKit.World);
        await LoadAsync(kit, room, player, client);
        var before = room.DumpChunk(Far);
        Assert.NotNull(before);
        Assert.Contains(before.Lines, line => line.StartsWith("entity e-crate prefab.crate", StringComparison.Ordinal));
        Assert.Contains(before.Lines, line => line.StartsWith("op 1 Place e-crate", StringComparison.Ordinal));

        OpenWorldKit.Release(player, Far);
        kit.Authority.Tick(room);
        Assert.Equal(OpenWorldChunkState.Idle, room.ChunkSlots[Far].State);
        kit.Authority.Wait(119_000);
        kit.Authority.Tick(room);
        Assert.True(room.ChunkSlots.ContainsKey(Far), "evicted before ChunkEvictAfter");

        kit.Authority.Wait(1_000);
        kit.Authority.Tick(room);

        Assert.False(room.ChunkSlots.ContainsKey(Far));
        Assert.Null(room.EntityByStableId("e-crate"));
        Assert.Equal(1, kit.Authority.Kit.Metrics.Sum("toyart.openworld.evictions"));

        await LoadAsync(kit, room, player, client);
        Assert.Equal(before, room.DumpChunk(Far));
    }

    [Fact]
    public async Task AChangedPersistentEntityIsWrittenOnEvictionAndComesBackChanged()
    {
        await using var kit = Kit();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Authority.Place(room, player, client, 10, 10, OpenWorldKit.World);
        await LoadAsync(kit, room, player, client);
        var crate = room.EntityByStableId("e-crate")!;
        room.SetBlobs(crate, new Dictionary<string, byte[]>(StringComparer.Ordinal) { ["health"] = [9] });
        var changed = room.DumpChunk(Far);

        OpenWorldKit.Release(player, Far);
        kit.Authority.Tick(room);
        kit.Authority.Wait(120_000);
        kit.Authority.Tick(room);
        Assert.False(room.ChunkSlots.ContainsKey(Far));

        await LoadAsync(kit, room, player, client);

        Assert.Equal(changed, room.DumpChunk(Far));
        Assert.Contains(changed!.Lines, line => line.Contains("health=09", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ASubscribedOrNearbyChunkStaysActive()
    {
        await using var kit = Kit();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Authority.Place(room, player, client, 10, 10, OpenWorldKit.World);
        await LoadAsync(kit, room, player, client);

        kit.Authority.Wait(600_000);
        kit.Authority.Tick(room);

        Assert.Equal(OpenWorldChunkState.Active, room.ChunkSlots[Far].State); // Subscribed.
        Assert.Equal(OpenWorldChunkState.Active, room.ChunkSlots[new ChunkKey(1, 1)].State); // Within ActivationRadius of the Player Character.
    }

    private static OpenWorldKit Kit()
    {
        var kit = new OpenWorldKit(services: (services, owner) => services.AddSingleton<IPersistenceWriter>(_ => new MemoryWriter(owner.Authority.Worlds)));
        kit.Authority.Levels.Prefabs["prefab.crate"] = new NetworkedSettings(Delegated: false, Transferable: true, Persist: true);
        var position = new Vector3d((Far.X * 64) + 5, 1, 7);
        kit.Authority.Worlds.Worlds[OpenWorldKit.World] = new GameWorldData(
            OpenWorldKit.World,
            [OpenWorldOps.Place(Far, 1, "e-crate", "prefab.crate", position), OpenWorldOps.Terrain(Far, 2, 300, "", 7)],
            [new PersistedEntity("e-crate", "prefab.crate", Far, position with { X = position.X + 1 }, QuaternionD.Identity, new Dictionary<string, byte[]> { ["health"] = [3] })]);
        return kit;
    }

    private static async Task LoadAsync(OpenWorldKit kit, Room room, Player player, Realtime.FakeRoomClient client)
    {
        client.Clear();
        OpenWorldKit.Request(player, client, OpenWorldKit.Want(Far.X, Far.Z));
        await kit.Authority.TickUntilAsync(room, () => client.Messages.OfType<ChunkEdits>().Any(edits => edits.ChunkX == Far.X));
    }
}
