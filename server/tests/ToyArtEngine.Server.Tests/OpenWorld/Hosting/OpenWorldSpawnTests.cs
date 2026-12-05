using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Tests.RoomCritical;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Hosting;

/// <summary>
/// M12 contract §10.3 in an Open World Room (M13 §11.5): a Player Character spawns at the home
/// Chunk's <c>spawnPoint</c> object, never another Active Chunk's, with its feet 5 cm above the
/// ground the Room knows there.
/// </summary>
public sealed class OpenWorldSpawnTests
{
    /// <summary>Each Chunk's spawn point x in Chunk-local mm: unique per Chunk, so a wrong pick shows.</summary>
    private static int SpawnXMm(ChunkKey chunk) => 20_000 + ((chunk.X + 8) * 100) + chunk.Z + 8;

    [Fact]
    public async Task APlayerSpawnsAtTheHomeChunksSpawnPointOnItsGround()
    {
        await using var kit = new OpenWorldKit();
        // Every spawn point says y = -5 m: below every terrain of the kit, as another Chunk's point
        // stands below the home Chunk's ground.
        kit.Provider.Produce = request =>
        [
            OpenWorldKit.Terrain(request.Chunk),
            CriticalRoomKit.Placements(CriticalRoomKit.Object(0, "spawnPoint", SpawnXMm(request.Chunk), -5_000, 8_870)),
        ];
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Authority.Place(room, player, client, 10, 10, OpenWorldKit.World);
        await kit.SettleAsync(room);
        Assert.Contains(room.ChunkSlots.Keys, chunk => chunk.X < 0); // Sorted first in the Room's object list.

        var spawn = kit.Authority.Join(OpenWorldKit.World).Joined.Spawn!;

        var position = Quantization.DequantizePosition(spawn, 64);
        var home = new ChunkKey(0, 0);
        Assert.Equal(SpawnXMm(home) / 1000.0, position.X, 3);
        Assert.Equal(8.87, position.Z, 3);
        Assert.True(room.CriticalWorld.TryGetHeight(position.X, position.Z, out var ground));
        Assert.Equal(ground + 0.05 + 0.5, position.Y, 2); // Feet 5 cm above the ground, half the default 1 m capsule.
    }
}
