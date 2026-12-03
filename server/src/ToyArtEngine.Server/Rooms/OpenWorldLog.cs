using Microsoft.Extensions.Logging;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The log messages of Open World Rooms (M13 contract §11, §12, §18), compiled by the logging source
/// generator. Codes go in the structured <c>Code</c> property.
/// </summary>
internal static partial class OpenWorldLog
{
    /// <summary>A Room pinned its content at start (§11.6).</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "Room {RoomId}: Level {Level} pinned at revision \"{LevelRevision}\", Level Recipe \"{Recipe}\" at \"{RecipeRevision}\"")]
    public static partial void ContentPinned(ILogger logger, string roomId, string level, string levelRevision, string recipe, string recipeRevision);

    /// <summary>A Chunk want was refused (§12.1).</summary>
    [LoggerMessage(Level = LogLevel.Debug, Message = "{Code} Room {RoomId}: Chunk ({ChunkX}, {ChunkZ}) refused to Player {PlayerId}: {Reason}")]
    public static partial void ChunkRefused(ILogger logger, string code, string roomId, int chunkX, int chunkZ, int playerId, string reason);

    /// <summary>A Chunk slot's stored state could not be loaded (§11.2); the next want retries.</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} Room {RoomId}: Chunk {Chunk} could not be loaded: {Reason}")]
    public static partial void ChunkLoadFailed(ILogger logger, string code, string roomId, string chunk, string reason);

    /// <summary>A Chunk slot was evicted (§11.2).</summary>
    [LoggerMessage(Level = LogLevel.Debug, Message = "Room {RoomId}: Chunk ({ChunkX}, {ChunkZ}) evicted after {IdleMs} ms idle")]
    public static partial void ChunkEvicted(ILogger logger, string roomId, int chunkX, int chunkZ, long idleMs);
}
