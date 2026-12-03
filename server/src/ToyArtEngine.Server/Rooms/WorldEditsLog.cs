using Microsoft.Extensions.Logging;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The log messages of a Room's terrain and Kit Piece edits and Edit Layer compactions (M13 contract
/// §13, §18; category <c>ToyArtEngine.Rooms</c>), compiled by the logging source generator. Codes go
/// in the structured <c>Code</c> property.
/// </summary>
internal static partial class WorldEditsLog
{
    /// <summary>An edit was refused (permission, quota, validation or a Chunk that is not loaded).</summary>
    [LoggerMessage(Level = LogLevel.Debug, Message = "{Code} Room {RoomId}: {Action} of Player {PlayerId} refused: {Reason}")]
    public static partial void EditRefused(ILogger logger, string code, string roomId, string action, int playerId, string reason);

    /// <summary>A Chunk's Edit Layer was folded.</summary>
    [LoggerMessage(Level = LogLevel.Debug, Message = "Room {RoomId}: Chunk {Chunk} compacted through seq {CompactedThrough} ({Before} ops to {After})")]
    public static partial void Compacted(ILogger logger, string roomId, World.ChunkKey chunk, uint compactedThrough, int before, int after);

    /// <summary>Writing a folded layer failed; the unfolded layer stays and the compaction is retried.</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} Room {RoomId}: {Reason}")]
    public static partial void CompactionFailed(ILogger logger, string code, string roomId, string reason);
}
