using ToyArtEngine.Server.Gameplay;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Spawns from Critical Data (M12 contract §10.3, the NET-27 extension): a Level without a spawn
/// point of its spawn point name places Player Characters at the Critical Data's
/// <c>spawnPoint</c> objects in turn (round robin per Room, in step then id order), 5 cm above the
/// object, facing its yaw. Player saves still win.
/// </summary>
internal sealed partial class Room
{
    /// <summary>The Gameplay Object type Player Characters spawn at.</summary>
    internal const string CriticalSpawnPointType = "spawnPoint";

    /// <summary>How far above a <c>spawnPoint</c> object a Player Character is placed, in metres.</summary>
    internal const double CriticalSpawnLift = 0.05;

    private int _nextCriticalSpawn;

    /// <summary>Places <paramref name="character"/> at the next <c>spawnPoint</c> object; false when the Critical Data has none.</summary>
    private bool TryPlaceAtCriticalSpawn(ServerEntity character, long nowMs)
    {
        var points = CriticalWorld.Objects.Where(entry => entry.Type == CriticalSpawnPointType).ToList();
        if (points.Count == 0)
        {
            return false;
        }

        var point = points[_nextCriticalSpawn++ % points.Count];
        var size = (double)RoomCriticalWorld.ChunkSizeMeters;
        var position = new Vector3d(
            (size * _criticalChunk.X) + (point.XMm / 1000.0),
            (point.YMm / 1000.0) + CriticalSpawnLift,
            (size * _criticalChunk.Z) + (point.ZMm / 1000.0));
        var halfYaw = point.YawMdeg / 1000.0 * Math.PI / 360.0;
        Place(character, Quantize(position, new QuaternionD(0, Math.Sin(halfYaw), 0, Math.Cos(halfYaw))), nowMs);
        return true;
    }
}
