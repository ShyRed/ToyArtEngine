namespace ToyArtEngine.Server.Diagnostics;

/// <summary>
/// The <c>TAEnnnn</c> codes the C# server raises. The code space is shared with TS (docs/errors.md):
/// the first digit is the owning package, and codes are never reused or renumbered. Server codes
/// live in TAE85xx–89xx (85xx hosting, 86xx auth and Accounts, 87xx storage, 88xx Projects and
/// Assets, 89xx realtime and Rooms); factories that build the matching exceptions are in <c>ServerErrors</c>.
/// </summary>
public static class ToyArtErrorCodes
{
    /// <summary>A <c>DeriveSeed</c> integer part outside the safe-integer range ±(2^53 − 1).</summary>
    public const string InvalidSeedPart = "TAE1301";

    /// <summary>A <c>DeriveSeed</c> string part with a lone UTF-16 surrogate (no UTF-8 encoding).</summary>
    public const string InvalidSeedString = "TAE1302";

    /// <summary>
    /// Invalid <see cref="Generation.SeededRandom"/> arguments: <c>Int</c> with min &gt; max, <c>Pick</c>
    /// on an empty list, bad <c>WeightedIndex</c> weights or an all-zero state.
    /// </summary>
    public const string InvalidRandomArguments = "TAE1303";

    /// <summary>No <c>ToyArt:Auth:SigningKey</c> outside Development/Testing (startup).</summary>
    public const string MissingSigningKey = "TAE8501";

    /// <summary>Too many requests for a rate-limit policy (429).</summary>
    public const string RateLimited = "TAE8502";

    /// <summary>The <c>ToyArt</c> options are invalid; every problem listed (startup).</summary>
    public const string InvalidServerOptions = "TAE8503";

    /// <summary>An unexpected server error (500).</summary>
    public const string UnhandledServerError = "TAE8504";

    /// <summary>No engine or Game endpoint matches this <c>/api</c> path and method (404).</summary>
    public const string UnknownApiRoute = "TAE8505";

    /// <summary>No client directory and no embedded client (startup warning).</summary>
    public const string NoClientFiles = "TAE8506";

    /// <summary>The Development proxy cannot reach Vite (502 and a warning).</summary>
    public const string ViteUnreachable = "TAE8507";

    /// <summary>Username or password is wrong (401).</summary>
    public const string InvalidCredentials = "TAE8601";

    /// <summary>Too many failed sign-ins; the Account is locked for a while (429).</summary>
    public const string AccountLocked = "TAE8602";

    /// <summary>The password breaks the password policy (422).</summary>
    public const string WeakPassword = "TAE8603";

    /// <summary>Another Account has this username (409).</summary>
    public const string UsernameTaken = "TAE8604";

    /// <summary>Username or display name breaks its rule (422).</summary>
    public const string InvalidAccountField = "TAE8605";

    /// <summary>Missing, invalid, expired or revoked access token (401).</summary>
    public const string NotAuthenticated = "TAE8606";

    /// <summary>The Account lacks the role or Project permission (403).</summary>
    public const string Forbidden = "TAE8607";

    /// <summary>Unknown, expired, revoked or reused refresh token (401).</summary>
    public const string RefreshRejected = "TAE8608";

    /// <summary>Upgrade needs a Guest Account (409).</summary>
    public const string NotAGuest = "TAE8609";

    /// <summary>The settings body is not a valid <c>settings</c> document envelope or too large (422).</summary>
    public const string InvalidAccountSettings = "TAE8610";

    /// <summary>No sign-in provider of that name (404).</summary>
    public const string UnknownAuthProvider = "TAE8611";

    /// <summary>No Account with that id (404).</summary>
    public const string AccountNotFound = "TAE8612";

    /// <summary><c>refresh</c>/<c>logout</c> without <c>X-ToyArt-Csrf: 1</c> (403).</summary>
    public const string MissingCsrfHeader = "TAE8613";

    /// <summary>A migration failed and was rolled back (startup).</summary>
    public const string MigrationFailed = "TAE8701";

    /// <summary>The database has migrations this server does not know (startup).</summary>
    public const string DatabaseNewerThanServer = "TAE8702";

    /// <summary>The database file or data folder cannot be created or opened (startup).</summary>
    public const string StorageUnavailable = "TAE8703";

    /// <summary>The upload exceeds <c>Uploads:MaxBytes</c> (413).</summary>
    public const string UploadTooLarge = "TAE8801";

    /// <summary>Not an allowed upload format, or the extension does not match the content (415).</summary>
    public const string UploadFormatRejected = "TAE8802";

    /// <summary>Image sides outside 1…MaxImageDimension, or an unreadable header (422).</summary>
    public const string ImageDimensionsRejected = "TAE8803";

    /// <summary>The glTF structure is invalid (422).</summary>
    public const string InvalidGltf = "TAE8804";

    /// <summary>The document changed since the given Revision (409).</summary>
    public const string RevisionConflict = "TAE8805";

    /// <summary>Envelope, id or normalization problems of a document body (422).</summary>
    public const string InvalidDocument = "TAE8806";

    /// <summary>No document with that Asset ID (404).</summary>
    public const string DocumentNotFound = "TAE8807";

    /// <summary>The Asset ID breaks the M04 rules or has a prefix this route does not store (422).</summary>
    public const string InvalidAssetId = "TAE8808";

    /// <summary>This server hosts another Project (404).</summary>
    public const string UnknownProject = "TAE8809";

    /// <summary>Two files in <c>content/</c> declare the same id (500).</summary>
    public const string DuplicateDocumentId = "TAE8810";

    /// <summary>No Asset with that id (404).</summary>
    public const string AssetNotFound = "TAE8811";

    /// <summary>An Asset (or upload file) with that id or name already exists (409).</summary>
    public const string AssetExists = "TAE8812";

    /// <summary>A document write without <c>If-Match</c> or <c>If-None-Match: *</c> (428).</summary>
    public const string PreconditionRequired = "TAE8813";

    /// <summary><c>X-ToyArt-File-Name</c> is missing or breaks the file-name rule (422).</summary>
    public const string InvalidFileName = "TAE8814";

    /// <summary>A browser <c>Origin</c> that is neither the server's own nor in <c>Realtime:AllowedOrigins</c> (403 before the upgrade).</summary>
    public const string WebSocketOriginRefused = "TAE8901";

    /// <summary>The client's <c>Hello.protocolVersion</c> differs from the server's (<c>Refused versionMismatch</c>).</summary>
    public const string ProtocolVersionMismatch = "TAE8902";

    /// <summary>The realtime handshake failed: not an upgrade, no known subprotocol, no Hello in time or no valid token.</summary>
    public const string RealtimeHandshakeFailed = "TAE8903";

    /// <summary>A client message is larger than <c>Realtime:MaxMessageBytes</c> (close 1009).</summary>
    public const string MessageTooLarge = "TAE8904";

    /// <summary>A client message is malformed, too deep or breaks a schema limit (close 1008).</summary>
    public const string MessageRejected = "TAE8905";

    /// <summary>An owned update for an Entity the sender does not own (dropped).</summary>
    public const string NotOwner = "TAE8906";

    /// <summary>An owned update failed a sanity check; the Owner got a Correction.</summary>
    public const string OwnedUpdateCorrected = "TAE8907";

    /// <summary>The Room has no free seat (<c>RoomRefused full</c>).</summary>
    public const string RoomFull = "TAE8908";

    /// <summary>No open Room with that id or Join Code, or an invalid Level key.</summary>
    public const string RoomNotFound = "TAE8909";

    /// <summary><c>Realtime:MaxRooms</c> Rooms are open (<c>RoomRefused roomLimit</c>).</summary>
    public const string RoomLimitReached = "TAE8910";

    /// <summary>Listing or joining by code in single-player mode (<c>RoomRefused singlePlayer</c>).</summary>
    public const string SinglePlayerOnly = "TAE8911";

    /// <summary>A Component blob over <c>Realtime:MaxComponentBytes</c> or with an unknown Component id (dropped).</summary>
    public const string ComponentBlobRejected = "TAE8912";

    /// <summary>A connection exceeded <c>Realtime:MaxMessagesPerSecond</c> for 2 s (disconnected).</summary>
    public const string MessageRateLimited = "TAE8913";

    /// <summary>A connection's Snapshots were skipped for <c>Realtime:SlowConsumerTimeout</c> (disconnected).</summary>
    public const string SlowConsumer = "TAE8914";

    /// <summary>The <c>toyart-json</c> subprotocol is disabled on this server.</summary>
    public const string JsonDebugDisabled = "TAE8915";

    /// <summary>The same Account joined the Room from another connection; the older Player was replaced.</summary>
    public const string PlayerReplaced = "TAE8916";
}
