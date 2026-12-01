using Microsoft.Extensions.Logging;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The log messages of server authority (M10 contract §5–§7, §11.1; category <c>ToyArtEngine.Rooms</c>):
/// content reads, the Level catalog, ownership, delegation, Entity messages and the Level flow.
/// Codes go in the structured <c>Code</c> property.
/// </summary>
internal static partial class AuthorityLog
{
    /// <summary>A content source failed to read a document; the next source is tried.</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "Content {AssetId} could not be read from {Source}: {Problem}")]
    public static partial void ContentReadFailed(ILogger logger, string assetId, string source, string problem);

    /// <summary>TAE8918: a Level or Prefab document failed to parse (once per key and revision).</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} {What}")]
    public static partial void LevelUnreadable(ILogger logger, string code, string what);

    /// <summary>An ownership request or release was answered.</summary>
    [LoggerMessage(Level = LogLevel.Debug, Message = "Room {RoomId}: Player {PlayerId} {Action} Net Id {NetId}: {Outcome}")]
    public static partial void Ownership(ILogger logger, string roomId, int playerId, string action, uint netId, string outcome);

    /// <summary>A delegated Entity got a new Owner.</summary>
    [LoggerMessage(Level = LogLevel.Debug, Message = "Room {RoomId}: Net Id {NetId} delegated to Player {PlayerId} ({Reason})")]
    public static partial void Delegated(ILogger logger, string roomId, uint netId, int playerId, string reason);

    /// <summary>TAE8931: an Entity message was dropped.</summary>
    [LoggerMessage(Level = LogLevel.Debug, Message = "{Code} Room {RoomId}: Entity message {Tag} from Player {PlayerId} to Net Id {NetId} dropped: {Reason}")]
    public static partial void EntityMessageDropped(ILogger logger, string code, string roomId, int tag, int playerId, uint netId, string reason);

    /// <summary>An Entity message handler threw; the message was dropped.</summary>
    [LoggerMessage(Level = LogLevel.Error, Message = "{Code} Room {RoomId}: the handler of Entity message {Name} from Player {PlayerId} threw; dropped")]
    public static partial void EntityMessageHandlerFailed(ILogger logger, Exception exception, string code, string roomId, string name, int playerId);

    /// <summary>A Level change started loading.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "Room {RoomId}: Level change to {Level} ({Reason}) started")]
    public static partial void LevelChangeStarted(ILogger logger, string roomId, string level, ToyArtEngine.Protocol.LevelChangeReason reason);

    /// <summary>TAE8932: a Level change was refused.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "{Code} Room {RoomId}: Level change to {Level} by Player {PlayerId} refused: {Reason}")]
    public static partial void LevelChangeRefused(ILogger logger, string code, string roomId, string level, int playerId, string reason);

    /// <summary>The Room switched to the new Level (step 3).</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "Room {RoomId}: Level change {ChangeId} switched to {Level}; {Entities} networked Entities")]
    public static partial void LevelSwitched(ILogger logger, string roomId, uint changeId, string level, int entities);

    /// <summary>TAE8941: play started while members were still loading.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "{Code} Room {RoomId}: {What}")]
    public static partial void LevelReadyTimeout(ILogger logger, string code, string roomId, string what);

    /// <summary>TAE8938: a Game World or Player save failed to load.</summary>
    [LoggerMessage(Level = LogLevel.Error, Message = "{Code} Room {RoomId}: {What}")]
    public static partial void LoadFailed(ILogger logger, Exception exception, string code, string roomId, string what);

    /// <summary>TAE8938: a Player save failed to load before a join.</summary>
    [LoggerMessage(Level = LogLevel.Error, Message = "{Code} {What}")]
    public static partial void SaveLoadFailed(ILogger logger, Exception exception, string code, string what);
}
