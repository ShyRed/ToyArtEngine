using Microsoft.Extensions.Logging;
using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Rooms;

/// <summary>The log messages of guest seats (M20 §11.3; category <c>ToyArtEngine.Rooms</c>).</summary>
internal static partial class LocalPlayersLog
{
    /// <summary>A guest seat was refused (TAE8964 for <c>full</c>).</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "{Code} Local Player slot {Slot} of Player {PlayerId} refused: {Reason}")]
    public static partial void SeatRefused(ILogger logger, string code, int slot, int playerId, RoomRefusalReason reason);

    /// <summary>A guest seat became a member of a Room.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "Local Player slot {Slot} of Player {PrimaryPlayerId} joined Room {RoomId} as Player {PlayerId}; Player Character Net Id {NetId}")]
    public static partial void SeatJoined(ILogger logger, int slot, int primaryPlayerId, string roomId, int playerId, uint netId);
}
