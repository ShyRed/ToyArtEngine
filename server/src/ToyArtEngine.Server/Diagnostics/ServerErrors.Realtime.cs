using System.Globalization;

namespace ToyArtEngine.Server.Diagnostics;

/// <summary>
/// Realtime and Room errors (TAE89xx, M09 contract §13). Only TAE8901 and TAE8903 are HTTP answers
/// (before the WebSocket upgrade); the others travel as the <c>code</c> of a <c>Refused</c>,
/// <c>RoomRefused</c>, <c>RoomLeft</c> or <c>Disconnect</c> message and in the server log, with the
/// <see cref="ToyArtException.What"/> text as the message text. Tokens are never part of a message (S2).
/// </summary>
internal static partial class ServerErrors
{
    /// <summary>TAE8901: a browser origin that may not open <c>/ws</c>.</summary>
    public static ToyArtException WebSocketOriginRefused(string origin) => new(
        ToyArtErrorCodes.WebSocketOriginRefused,
        "WebSocket origin refused",
        $"A page from \"{origin}\" may not open the realtime connection.",
        "Browsers send cookies and credentials with WebSockets from any page, so /ws accepts only the server's own origin and the listed ones (SEC-13).",
        "Serve the Game from this server, or add the origin to ToyArt:Realtime:AllowedOrigins.");

    /// <summary>TAE8902: the client speaks another protocol version.</summary>
    public static ToyArtException ProtocolVersionMismatch(int clientVersion, int serverVersion) => new(
        ToyArtErrorCodes.ProtocolVersionMismatch,
        "Protocol version mismatch",
        string.Create(CultureInfo.InvariantCulture, $"The client speaks protocol version {clientVersion}; this server speaks {serverVersion}."),
        "Messages of different protocol versions are not compatible; usually the page is older than the server.",
        "Reload the page to get the current client.");

    /// <summary>TAE8903: the realtime handshake failed for <paramref name="reason"/>.</summary>
    public static ToyArtException RealtimeHandshakeFailed(string reason) => new(
        ToyArtErrorCodes.RealtimeHandshakeFailed,
        "Realtime handshake failed",
        $"The realtime connection was refused: {reason}.",
        "/ws needs a WebSocket upgrade with the toyart-msgpack or toyart-json subprotocol, then a Hello with a valid Access Token or Resume Token within the Hello timeout.",
        "Connect with @toyart/net's realtime client after signing in.");

    /// <summary>TAE8904: a client message over the byte limit.</summary>
    public static ToyArtException MessageTooLarge(int maxBytes) => new(
        ToyArtErrorCodes.MessageTooLarge,
        "Message too large",
        string.Create(CultureInfo.InvariantCulture, $"A client message is larger than {maxBytes} bytes; the connection is closed (1009)."),
        "The server refuses oversized messages while receiving them, before decoding anything (SEC-03).",
        "Send smaller messages, or raise ToyArt:Realtime:MaxMessageBytes.");

    /// <summary>TAE8905: a malformed or invalid client message.</summary>
    public static ToyArtException MessageRejected(string problem) => new(
        ToyArtErrorCodes.MessageRejected,
        "Message rejected",
        $"A client message was rejected: {problem}.",
        "Every client message is decoded with the byte, depth and schema limits before any Room sees it (SEC-03).",
        "Send only messages produced by the generated protocol codec of the same protocol version.");

    /// <summary>TAE8906: an owned update for an Entity the sender does not own.</summary>
    public static ToyArtException NotOwner(uint netId, int ownerPlayerId) => new(
        ToyArtErrorCodes.NotOwner,
        "Update for a non-owned Entity",
        string.Create(CultureInfo.InvariantCulture, $"An owned update for Net Id {netId} came from a Player that does not own it (Owner {ownerPlayerId}); it was dropped."),
        "Only the Owner's updates of an Entity are applied (SEC-07).",
        "Send owned updates only for the Entities this Player owns.");

    /// <summary>TAE8907: an owned update failed a sanity check.</summary>
    public static ToyArtException OwnedUpdateCorrected(uint netId, string reason) => new(
        ToyArtErrorCodes.OwnedUpdateCorrected,
        "Owned update corrected",
        string.Create(CultureInfo.InvariantCulture, $"The owned update of Net Id {netId} failed the {reason} check; the Owner received a Correction."),
        "The server stores only plausible movement (SRV-17): speed, teleport distance and altitude are checked.",
        "Mark intended teleports with the teleport flag, or raise the ToyArt:Realtime:Validation limits.");

    /// <summary>TAE8908: the Room is full.</summary>
    public static ToyArtException RoomFull(int maxPlayers) => new(
        ToyArtErrorCodes.RoomFull,
        "Room full",
        string.Create(CultureInfo.InvariantCulture, $"The Room already has {maxPlayers} Players."),
        "Seats are limited by ToyArt:MaxPlayersPerRoom.",
        "Join another Room, quick join, or create a new Room.");

    /// <summary>TAE8909: no such open Room, or an invalid Level key.</summary>
    public static ToyArtException RoomNotFound(string what) => new(
        ToyArtErrorCodes.RoomNotFound,
        "Room not found or invalid Level",
        what,
        "Rooms are found by Room id or Join Code while they are open; Level keys match ^[a-z0-9][a-z0-9._/-]{0,127}$.",
        "Check the Join Code or Level key, or quick join.");

    /// <summary>TAE8910: the Room limit is reached.</summary>
    public static ToyArtException RoomLimitReached(int maxRooms) => new(
        ToyArtErrorCodes.RoomLimitReached,
        "Room limit reached",
        string.Create(CultureInfo.InvariantCulture, $"This server already runs {maxRooms} Rooms."),
        "Each Room runs its own tick loop; ToyArt:Realtime:MaxRooms protects the process.",
        "Join an existing Room, try again later, or raise ToyArt:Realtime:MaxRooms.");

    /// <summary>TAE8911: a Rooms-mode request on a single-player server.</summary>
    public static ToyArtException SinglePlayerOnly() => new(
        ToyArtErrorCodes.SinglePlayerOnly,
        "Not available in single-player",
        "Joining another Player's Room is not available: the server runs in single-player mode.",
        "With ToyArt:Realtime:Mode = SinglePlayer every Player gets a private one-Player Room (SRV-29).",
        "Create or quick join instead, or set ToyArt:Realtime:Mode to Rooms.");

    /// <summary>TAE8912: a Component blob was dropped.</summary>
    public static ToyArtException ComponentBlobRejected(int componentId, string reason) => new(
        ToyArtErrorCodes.ComponentBlobRejected,
        "Component blob rejected",
        string.Create(CultureInfo.InvariantCulture, $"The blob of Component id {componentId} was dropped: {reason}."),
        "Opaque Component blobs are limited by ToyArt:Realtime:MaxComponentBytes and must use an id of the Room's Component name table (SRV-34).",
        "Keep replicated Components small and declare their names when joining the Room.");

    /// <summary>TAE8913: the message rate limit was exceeded for too long.</summary>
    public static ToyArtException MessageRateLimited(int perSecond) => new(
        ToyArtErrorCodes.MessageRateLimited,
        "Message rate limit exceeded",
        string.Create(CultureInfo.InvariantCulture, $"The connection sent more than {perSecond} messages per second for 2 seconds."),
        "Each connection has a token bucket; excess messages are dropped, and a connection that keeps exceeding it is closed.",
        "Send owned updates at the server's tick rate, or raise ToyArt:Realtime:MaxMessagesPerSecond.");

    /// <summary>TAE8914: the client did not read its Snapshots.</summary>
    public static ToyArtException SlowConsumer(TimeSpan timeout) => new(
        ToyArtErrorCodes.SlowConsumer,
        "Slow consumer disconnected",
        string.Create(CultureInfo.InvariantCulture, $"Snapshots for this connection were skipped for {timeout.TotalSeconds} seconds."),
        "A client that does not read its messages would make the server queue without bound.",
        "Check the client's network and frame rate; reconnecting resumes the Player.");

    /// <summary>TAE8915: JSON debug mode is off.</summary>
    public static ToyArtException JsonDebugDisabled() => new(
        ToyArtErrorCodes.JsonDebugDisabled,
        "JSON debug mode disabled",
        "The toyart-json subprotocol is disabled on this server.",
        "The JSON debug encoding is a development tool; by default only Development servers allow it.",
        "Use toyart-msgpack, or set ToyArt:Realtime:AllowJsonDebug to true.");

    /// <summary>TAE8916: another connection of the same Account took the Player's place.</summary>
    public static ToyArtException PlayerReplaced() => new(
        ToyArtErrorCodes.PlayerReplaced,
        "Player replaced",
        "The same Account joined this Room from another connection; this connection's Player was replaced.",
        "An Account is one Player per Room, so a second tab takes over the seat.",
        "Close the other tab, or sign in with another Account (tab-scoped guests in development).");
}
