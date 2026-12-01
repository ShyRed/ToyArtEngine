using Microsoft.Extensions.Logging;

namespace ToyArtEngine.Server.Gameplay.Internal;

/// <summary>
/// The log messages of Game Actions and Room hooks (the Room's logger, category <c>ToyArtEngine.Rooms</c>),
/// compiled by the logging source generator. Codes go in the structured <c>Code</c> property.
/// </summary>
internal static partial class GameplayLog
{
    /// <summary>TAE8919, TAE8920, TAE8921, TAE8924: a Game Action was refused before a handler ran.</summary>
    [LoggerMessage(Level = LogLevel.Debug, Message = "{Code} Game Action {Action} (tag {Tag}, request {RequestId}) of Player {PlayerId} in Room {RoomId} refused: {Reason}")]
    public static partial void ActionRefused(ILogger logger, string code, string action, int tag, uint requestId, int playerId, string roomId, string reason);

    /// <summary>TAE8922: a Rule Handler did not finish in time.</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} Game Action {Action} (request {RequestId}) of Player {PlayerId} in Room {RoomId} timed out after {TimeoutMs} ms")]
    public static partial void ActionTimedOut(ILogger logger, string code, string action, uint requestId, int playerId, string roomId, long timeoutMs);

    /// <summary>TAE8923: a Rule Handler threw.</summary>
    [LoggerMessage(Level = LogLevel.Error, Message = "{Code} Game Action {Action} (request {RequestId}) of Player {PlayerId} in Room {RoomId} failed")]
    public static partial void ActionFailed(ILogger logger, Exception exception, string code, string action, uint requestId, int playerId, string roomId);

    /// <summary>TAE8923: a Rule Handler answered with a result or error that breaks the wire limits.</summary>
    [LoggerMessage(Level = LogLevel.Error, Message = "{Code} Game Action {Action} (request {RequestId}) of Player {PlayerId} in Room {RoomId} answered an invalid result: {Problem}")]
    public static partial void ActionResultInvalid(ILogger logger, string code, string action, uint requestId, int playerId, string roomId, string problem);

    /// <summary>A Room hook or a continuation on the Room thread threw.</summary>
    [LoggerMessage(Level = LogLevel.Error, Message = "{Code} {What} in Room {RoomId} failed")]
    public static partial void RoomCallbackFailed(ILogger logger, Exception exception, string code, string what, string roomId);
}
