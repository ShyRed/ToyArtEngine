using Microsoft.Extensions.Logging;

namespace ToyArtEngine.Server.Realtime;

/// <summary>
/// The log messages of realtime connections (category <c>ToyArtEngine.Realtime</c>, M09 contract §14),
/// compiled by the logging source generator. Codes go in the structured <c>Code</c> property. Access
/// Tokens and Resume Tokens are never logged (invariant 2).
/// </summary>
internal static partial class RealtimeLog
{
    /// <summary>A WebSocket was accepted.</summary>
    [LoggerMessage(Level = LogLevel.Debug, Message = "Realtime connection {ConnectionId} opened ({Subprotocol})")]
    public static partial void Opened(ILogger logger, string connectionId, string subprotocol);

    /// <summary>A connection ended.</summary>
    [LoggerMessage(Level = LogLevel.Debug, Message = "Realtime connection {ConnectionId} closed")]
    public static partial void Closed(ILogger logger, string connectionId);

    /// <summary>A Hello was accepted.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "Realtime connection {ConnectionId} is Player {PlayerId} of Account {AccountId} (resumed {Resumed}; client engine {EngineVersion}, schema {SchemaHash})")]
    public static partial void Welcomed(ILogger logger, string connectionId, int playerId, string accountId, bool resumed, string engineVersion, string schemaHash);

    /// <summary>TAE8902: an old client (information, not a warning: old tabs are normal).</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "{Code} realtime connection {ConnectionId} speaks protocol version {ClientVersion}, the server {ServerVersion}")]
    public static partial void VersionMismatch(ILogger logger, string code, string connectionId, int clientVersion, int serverVersion);

    /// <summary>A refused handshake (TAE8903, TAE8915).</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "{Code} realtime connection {ConnectionId} refused: {Reason}")]
    public static partial void Refused(ILogger logger, string code, string connectionId, ToyArtEngine.Protocol.RefusalReason reason);

    /// <summary>TAE8901: a foreign origin.</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} WebSocket from origin {Origin} refused")]
    public static partial void OriginRefused(ILogger logger, string code, string origin);

    /// <summary>TAE8903 before the upgrade: not a WebSocket request or no known subprotocol.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "{Code} /ws request refused: {Reason}")]
    public static partial void UpgradeRefused(ILogger logger, string code, string reason);

    /// <summary>TAE8904: a message over the byte limit.</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} realtime connection {ConnectionId} sent a message over {MaxBytes} bytes; closing (1009)")]
    public static partial void TooLarge(ILogger logger, string code, string connectionId, int maxBytes);

    /// <summary>TAE8905: a malformed or invalid message.</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} realtime connection {ConnectionId} sent a rejected message at \"{Path}\": {Rule}; closing (1008)")]
    public static partial void Rejected(ILogger logger, string code, string connectionId, string path, string rule);

    /// <summary>TAE8913: rate limited for too long.</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} realtime connection {ConnectionId} exceeded {PerSecond} messages per second for 2 s; closing")]
    public static partial void RateLimited(ILogger logger, string code, string connectionId, int perSecond);

    /// <summary>The silence timeout closed a connection.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "Realtime connection {ConnectionId} was silent for {Milliseconds} ms; closing")]
    public static partial void TimedOut(ILogger logger, string connectionId, long milliseconds);

    /// <summary>The server built a message its own codec refused (a server bug); the message is not sent.</summary>
    [LoggerMessage(Level = LogLevel.Error, Message = "Realtime connection {ConnectionId}: the server built an invalid {Type} message")]
    public static partial void EncodeFailed(ILogger logger, Exception exception, string connectionId, string type);

    /// <summary>TAE8978: a client of another engine version (information: old tabs are normal, M17 §4.3).</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "{Code} realtime connection {ConnectionId} runs engine version {ClientVersion}, the server {ServerVersion}")]
    public static partial void EngineVersionMismatch(ILogger logger, string code, string connectionId, string clientVersion, string serverVersion);

    /// <summary>A Hello without an engine version: the engine check is skipped (M17 §4.3).</summary>
    [LoggerMessage(Level = LogLevel.Debug, Message = "Realtime connection {ConnectionId}: engine version not sent")]
    public static partial void EngineVersionNotSent(ILogger logger, string connectionId);
}
