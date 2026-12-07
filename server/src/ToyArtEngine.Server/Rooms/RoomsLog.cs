using Microsoft.Extensions.Logging;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The log messages of Rooms and owned-update validation (category <c>ToyArtEngine.Rooms</c>, M09
/// contract §14), compiled by the logging source generator. Codes go in the structured
/// <c>Code</c> property; tokens are never logged.
/// </summary>
internal static partial class RoomsLog
{
    /// <summary>A Room opened.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "Room {RoomId} ({JoinCode}) opened for Level {Level}, private {IsPrivate}, {MaxPlayers} seats")]
    public static partial void RoomOpened(ILogger logger, string roomId, string joinCode, string level, bool isPrivate, int maxPlayers);

    /// <summary>A Room closed.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "Room {RoomId} closed")]
    public static partial void RoomClosed(ILogger logger, string roomId);

    /// <summary>A Player joined a Room.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "Player {PlayerId} joined Room {RoomId} on {ConnectionId}; Player Character Net Id {NetId}")]
    public static partial void PlayerJoined(ILogger logger, int playerId, string roomId, string connectionId, uint netId);

    /// <summary>A join was superseded by a newer reservation of the same Player before it applied; it was not applied.</summary>
    [LoggerMessage(Level = LogLevel.Debug, Message = "Player {PlayerId}: join of Room {RoomId} (request {RequestId}) superseded by a newer join; skipped")]
    public static partial void JoinSuperseded(ILogger logger, int playerId, string roomId, uint requestId);

    /// <summary>A Player left a Room.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "Player {PlayerId} left Room {RoomId} ({Reason})")]
    public static partial void PlayerLeft(ILogger logger, int playerId, string roomId, string reason);

    /// <summary>TAE8514: an admin kicked a Player (M17 §7.2).</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "{Code} Player {PlayerId} was kicked from Room {RoomId} by an admin")]
    public static partial void PlayerKicked(ILogger logger, string code, int playerId, string roomId);

    /// <summary>A Player of the same Account replaced an older one.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "{Code} Player {NewPlayerId} replaced Player {OldPlayerId} of the same Account in Room {RoomId}")]
    public static partial void PlayerReplaced(ILogger logger, string code, int newPlayerId, int oldPlayerId, string roomId);

    /// <summary>A Room request was refused.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "{Code} Room request {RequestId} of Player {PlayerId} refused: {Reason}")]
    public static partial void RequestRefused(ILogger logger, string code, uint requestId, int playerId, ToyArtEngine.Protocol.RoomRefusalReason reason);

    /// <summary>TAE8906: an owned update for a non-owned Entity was dropped.</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} connection {ConnectionId} Player {PlayerId} sent an update for Net Id {NetId} owned by {OwnerPlayerId}; dropped")]
    public static partial void NotOwner(ILogger logger, string code, string connectionId, int playerId, uint netId, int ownerPlayerId);

    /// <summary>TAE8907: an owned update was corrected.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "{Code} connection {ConnectionId} Player {PlayerId} Net Id {NetId} corrected ({Reason})")]
    public static partial void Corrected(ILogger logger, string code, string connectionId, int playerId, uint netId, string reason);

    /// <summary>A teleport-flagged update was accepted.</summary>
    [LoggerMessage(Level = LogLevel.Debug, Message = "Player {PlayerId} Net Id {NetId} teleported")]
    public static partial void Teleported(ILogger logger, int playerId, uint netId);

    /// <summary>TAE8912: a Component blob was dropped.</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} Room {RoomId} Player {PlayerId} Net Id {NetId}: blob of Component id {ComponentId} ({Bytes} bytes) dropped: {Reason}")]
    public static partial void ComponentRejected(ILogger logger, string code, string roomId, int playerId, uint netId, int componentId, int bytes, string reason);

    /// <summary>A declared Component name breaks the name rule or does not fit the table.</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "Room {RoomId}: Component name \"{Name}\" skipped (must match ^[a-z][A-Za-z0-9]{{0,63}}$, at most 4096 names and 64 per Account)")]
    public static partial void InvalidComponentName(ILogger logger, string roomId, string name);

    /// <summary>A built Snapshot broke the schema's limits; it was not sent and the member's baseline was reset.</summary>
    [LoggerMessage(Level = LogLevel.Error, Message = "Room {RoomId}: Snapshot for connection {ConnectionId} not sent: {Problem}")]
    public static partial void SnapshotInvalid(ILogger logger, string roomId, string connectionId, string problem);

    /// <summary>TAE8914: a slow consumer was disconnected.</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} connection {ConnectionId} skipped Snapshots for {Milliseconds} ms; disconnected")]
    public static partial void SlowConsumer(ILogger logger, string code, string connectionId, long milliseconds);

    /// <summary>A Tick threw; the loop keeps running.</summary>
    [LoggerMessage(Level = LogLevel.Error, Message = "Room {RoomId} Tick {Tick} failed")]
    public static partial void TickFailed(ILogger logger, Exception exception, string roomId, uint tick);
}
