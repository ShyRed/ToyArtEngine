using ToyArtEngine.Server.Gameplay;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Spawns from Critical Data (M12 contract §10.3, the NET-27 extension): a Level without a spawn
/// point of its spawn point name places Player Characters at the Critical Data's
/// <c>spawnPoint</c> objects in turn (round robin per Room, in step then id order), with the
/// capsule's feet 5 cm above the object, facing its yaw. Player saves still win.
/// </summary>
/// <remarks>
/// A <c>spawnPoint</c> object's y is the ground (feet) height, but the server's transform of a
/// Player Character is its capsule centre, so the Room adds half of
/// <c>Generation:SpawnCharacterHeight</c>: y = yMm/1000 + 0.05 + height/2. Without it the capsule
/// would start half inside the ground wherever the client cannot lift it (no terrain output).
/// The feet never start below the ground the Room knows at the point (an Open World's Edit Layer
/// may have raised it).
/// <para>
/// In an Open World Room <see cref="CriticalWorld"/> lists the objects of every Active Chunk, each
/// Chunk-local, so only the home Chunk's <c>spawnPoint</c> objects count: offset by the home Chunk,
/// another Chunk's point stood at its own height in the wrong place, often under the terrain, and
/// the client's character fell through the heightfield.
/// </para>
/// </remarks>
internal sealed partial class Room
{
    /// <summary>The Gameplay Object type Player Characters spawn at.</summary>
    internal const string CriticalSpawnPointType = "spawnPoint";

    /// <summary>How far above a <c>spawnPoint</c> object a Player Character's feet are placed, in metres.</summary>
    internal const double CriticalSpawnLift = 0.05;

    private int _nextCriticalSpawn;

    /// <summary>Places <paramref name="character"/> at the next <c>spawnPoint</c> object; false when the Critical Data has none.</summary>
    private bool TryPlaceAtCriticalSpawn(ServerEntity character, long nowMs)
    {
        var objects = OpenWorldCritical is OpenWorldCriticalWorld openWorld ? openWorld.ObjectsOf(_criticalChunk) : CriticalWorld.Objects;
        var points = objects.Where(entry => entry.Type == CriticalSpawnPointType).ToList();
        if (points.Count == 0)
        {
            return false;
        }

        var point = points[_nextCriticalSpawn++ % points.Count];
        var size = (double)RoomCriticalWorld.ChunkSizeMeters;
        var x = (size * _criticalChunk.X) + (point.XMm / 1000.0);
        var z = (size * _criticalChunk.Z) + (point.ZMm / 1000.0);
        var feet = point.YMm / 1000.0;
        if (CriticalWorld.TryGetHeight(x, z, out var ground) && ground > feet)
        {
            feet = ground;
        }

        var position = new Vector3d(x, feet + CriticalSpawnLift + (_settings.CriticalSpawnCharacterHeight / 2), z);
        var halfYaw = point.YawMdeg / 1000.0 * Math.PI / 360.0;
        Place(character, Quantize(position, new QuaternionD(0, Math.Sin(halfYaw), 0, Math.Cos(halfYaw))), nowMs);
        return true;
    }
}
