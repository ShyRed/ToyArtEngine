using Microsoft.Extensions.Logging;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The log messages of the Gameplay Kit's server side (M16 contract §18; category
/// <c>ToyArtEngine.Rooms</c>), compiled by the logging source generator. Codes go in the structured
/// <c>Code</c> property.
/// </summary>
internal static partial class KitLog
{
    /// <summary>A Level <c>spawner</c> entry could not be read; the Spawner is skipped (TAE8977).</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} Room {RoomId}: {Reason}")]
    public static partial void SpawnerSkipped(ILogger logger, string code, string roomId, string reason);

    /// <summary>A Spawner could not spawn (an invalid Prefab or Stable ID); it stops for this Level.</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} Room {RoomId}: the Spawner {Spawner} stopped: {Reason}")]
    public static partial void SpawnerFailed(ILogger logger, string code, string roomId, string spawner, string reason);

    /// <summary>A kit content document (dialogue, World Transformation) could not be read or parsed.</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} Room {RoomId}: {AssetId} is unusable: {Reason}")]
    public static partial void ContentUnusable(ILogger logger, string code, string roomId, string assetId, string reason);

    /// <summary>A kit action was refused (debug).</summary>
    [LoggerMessage(Level = LogLevel.Debug, Message = "{Code} Room {RoomId}: {Action} of Player {PlayerId} refused: {Reason}")]
    public static partial void ActionRefused(ILogger logger, string code, string roomId, string action, int playerId, string reason);
}
