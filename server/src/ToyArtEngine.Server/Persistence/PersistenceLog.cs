using Microsoft.Extensions.Logging;

namespace ToyArtEngine.Server.Persistence;

/// <summary>
/// The log messages of persistence and graceful shutdown (M10 contract §10, §15.2), compiled by the
/// logging source generator. The writer logs under <c>ToyArtEngine.Storage</c>, Rooms under
/// <c>ToyArtEngine.Rooms</c>. Codes go in the structured <c>Code</c> property.
/// </summary>
internal static partial class PersistenceLog
{
    /// <summary>TAE8937: a batch failed to write; it is retried once.</summary>
    [LoggerMessage(Level = LogLevel.Error, Message = "{Code}: {Batch} failed to write (attempt {Attempt}): {Problem}")]
    public static partial void WriteFailed(ILogger logger, string code, string batch, int attempt, string problem, Exception exception);

    /// <summary>A batch was not accepted (writer full or stopped); the Room keeps its records dirty.</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code}: {Batch} was not queued: the persistence writer is {State}; the records stay dirty")]
    public static partial void NotQueued(ILogger logger, string code, string batch, string state);

    /// <summary>TAE8938: a Game World or Player save failed to load.</summary>
    [LoggerMessage(Level = LogLevel.Error, Message = "{Code}: {What} failed to load in Room {RoomId}; it runs without persistence for it: {Problem}")]
    public static partial void LoadFailed(ILogger logger, string code, string what, string roomId, string problem, Exception exception);

    /// <summary>TAE8939: the shutdown budget ran out.</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code}: {Message}")]
    public static partial void ShutdownIncomplete(ILogger logger, string code, string message);

    /// <summary>The graceful shutdown wrote everything in time.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "Shutdown saved {Rooms} Rooms in {ElapsedMs} ms")]
    public static partial void ShutdownComplete(ILogger logger, int rooms, long elapsedMs);

    /// <summary>TAE8940: an Edit op was refused by the per-Chunk limit.</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code}: Room {RoomId}: Chunk {Chunk} has {Limit} Edit ops; the op was refused")]
    public static partial void EditLayerLimit(ILogger logger, string code, string roomId, string chunk, int limit);

    /// <summary>A Game World loaded for a Room.</summary>
    [LoggerMessage(Level = LogLevel.Debug, Message = "Room {RoomId}: Game World {WorldId} loaded ({EditOps} Edit ops, {Entities} Entity states)")]
    public static partial void WorldLoaded(ILogger logger, string roomId, string worldId, int editOps, int entities);
}
