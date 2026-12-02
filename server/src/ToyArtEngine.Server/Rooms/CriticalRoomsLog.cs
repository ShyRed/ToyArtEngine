using Microsoft.Extensions.Logging;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The log messages of a Room's Critical Data (M12 contract §10, §17; category
/// <c>ToyArtEngine.Rooms</c>), compiled by the logging source generator. Codes go in the structured
/// <c>Code</c> property.
/// </summary>
internal static partial class CriticalRoomsLog
{
    /// <summary>The Critical Data of a Room's Level could not be produced (load or regeneration).</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} Room {RoomId}: the Level Recipe {Recipe} gave no Critical Data for Chunk ({ChunkX}, {ChunkZ}): {Reason}")]
    public static partial void GenerationFailed(ILogger logger, string code, string roomId, string recipe, int chunkX, int chunkZ, string reason);

    /// <summary>A live preview regeneration was applied.</summary>
    [LoggerMessage(Level = LogLevel.Debug, Message = "Room {RoomId}: Critical Data revision {Revision} of Level {Level} applied for {Requests} preview requests")]
    public static partial void Regenerated(ILogger logger, string roomId, uint revision, string level, int requests);

    /// <summary>A live preview ended because the Level document was saved.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "Room {RoomId}: the live preview of Level {Level} ended (document revision {Revision})")]
    public static partial void PreviewEnded(ILogger logger, string roomId, string level, string revision);

    /// <summary>A resumed member gets the current Critical Data again in the next Tick.</summary>
    [LoggerMessage(Level = LogLevel.Debug, Message = "Room {RoomId}: Player {PlayerId} resumed; Critical Data revision {Revision} is sent again")]
    public static partial void Redeliver(ILogger logger, string roomId, int playerId, uint revision);

    /// <summary>A <c>CriticalParams</c> was refused.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "{Code} Critical preview request {RequestId} of Player {PlayerId} refused: {Reason}")]
    public static partial void PreviewRefused(ILogger logger, string code, uint requestId, int playerId, string reason);
}
