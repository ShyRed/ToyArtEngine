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

    /// <summary><c>ToyArt:Admin:Port</c> is in no bound address (error log after start, M17 §7.1).</summary>
    public const string AdminPortNotBound = "TAE8510";

    /// <summary>An <c>X-ToyArt-Admin-Key</c> header that matches no Admin API Key (401, M17 §7.1).</summary>
    public const string AdminApiKeyRejected = "TAE8511";

    /// <summary>An admin request body or query that fails validation (422 with <c>path</c>, M17 §7.2).</summary>
    public const string InvalidAdminRequest = "TAE8512";

    /// <summary>An admin Room route naming a Room or Player that does not exist (404, M17 §7.2).</summary>
    public const string RoomOrPlayerNotFound = "TAE8513";

    /// <summary>The <c>Disconnect.code</c> of a Player an admin kicked (M17 §7.2).</summary>
    public const string KickedByAdmin = "TAE8514";

    /// <summary>A backup could not be written (500 and an error log, M17 §10.2).</summary>
    public const string BackupFailed = "TAE8515";

    /// <summary>A backup was requested while one runs (409, M17 §10.2).</summary>
    public const string BackupAlreadyRunning = "TAE8516";

    /// <summary><c>Backups:RestoreFrom</c> could not be restored (startup, M17 §10.3).</summary>
    public const string RestoreFailed = "TAE8517";

    /// <summary><c>Backups:RestoreFrom</c> is set but the database file exists (warning log, M17 §10.3).</summary>
    public const string RestoreSkipped = "TAE8518";

    /// <summary>A Project Archive that fails validation; nothing is imported (422 with <c>path</c>, M17 §11.3).</summary>
    public const string InvalidProjectArchive = "TAE8519";

    /// <summary>A Project Archive larger than <c>Admin:MaxImportBytes</c> (413, M17 §11.3).</summary>
    public const string ProjectArchiveTooLarge = "TAE8520";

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

    /// <summary>A <c>Hello</c> or upgrade arrived while the server shuts down (M10 §10.7).</summary>
    public const string ShuttingDown = "TAE8917";

    /// <summary>A Level or Prefab document failed to parse; the Room runs it as a code Level (warning).</summary>
    public const string LevelUnreadable = "TAE8918";

    /// <summary>A Game Action tag no registered handler serves, or the Player is in no Room.</summary>
    public const string UnknownGameTag = "TAE8919";

    /// <summary>A Game payload failed its codec.</summary>
    public const string GamePayloadMalformed = "TAE8920";

    /// <summary>A Game Action was refused by the rate, cooldown or placed-character check.</summary>
    public const string GameActionRefused = "TAE8921";

    /// <summary>A Rule Handler did not finish within <c>Realtime:GameActionTimeout</c>.</summary>
    public const string GameActionTimeout = "TAE8922";

    /// <summary>A Rule Handler threw, or touched Room state off the Room thread.</summary>
    public const string GameActionFailed = "TAE8923";

    /// <summary>A Player has more than <c>Realtime:MaxPendingActionsPerPlayer</c> Game Actions running.</summary>
    public const string TooManyPendingActions = "TAE8924";

    /// <summary>The Game's registrations are invalid (startup).</summary>
    public const string GameSetupInvalid = "TAE8925";

    /// <summary>An ownership request for an unknown, Player Character or non-transferable Entity.</summary>
    public const string NotTransferable = "TAE8926";

    /// <summary>An ownership request for an Entity another Player holds.</summary>
    public const string OwnershipHeld = "TAE8927";

    /// <summary>An ownership request from too far away, or with an unplaced Player Character.</summary>
    public const string OwnershipTooFar = "TAE8928";

    /// <summary>An ownership request within <c>Realtime:OwnershipCooldown</c> of the last owner change.</summary>
    public const string OwnershipCooldown = "TAE8929";

    /// <summary>A release from a Player that does not own the Entity.</summary>
    public const string ReleaseNotOwner = "TAE8930";

    /// <summary>An Entity message was dropped (debug).</summary>
    public const string EntityMessageDropped = "TAE8931";

    /// <summary>A Level change was refused (not allowed, invalid key, change in progress).</summary>
    public const string LevelChangeRefused = "TAE8932";

    /// <summary>An inventory slot index outside the inventory.</summary>
    public const string InventoryInvalidSlot = "TAE8933";

    /// <summary>Fewer items than asked for.</summary>
    public const string InventoryNotEnough = "TAE8934";

    /// <summary>No room in the inventory for a move or split.</summary>
    public const string InventoryFull = "TAE8935";

    /// <summary>An item the item catalog does not know.</summary>
    public const string UnknownItem = "TAE8936";

    /// <summary>A persistence batch failed to write (retried once).</summary>
    public const string PersistenceWriteFailed = "TAE8937";

    /// <summary>A Game World or Player save failed to load; the Room runs without persistence.</summary>
    public const string PersistenceLoadFailed = "TAE8938";

    /// <summary>The graceful shutdown ran out of <c>Persistence:ShutdownTimeout</c> (warning).</summary>
    public const string ShutdownIncomplete = "TAE8939";

    /// <summary>A Chunk has <c>Persistence:MaxEditOpsPerChunk</c> Edit ops already.</summary>
    public const string EditLayerLimit = "TAE8940";

    /// <summary>Members were still loading when a Level change's ready timeout passed (information).</summary>
    public const string LevelReadyTimeout = "TAE8941";

    /// <summary>Two Critical Generators are registered with one name (M12 §4.1).</summary>
    public const string DuplicateCriticalGenerator = "TAE8942";

    /// <summary><c>CriticalPayload.From</c>/<c>As</c> for a type or tag without a formatter.</summary>
    public const string CriticalDataTypeNotRegistered = "TAE8943";

    /// <summary>A Level Recipe that is missing, invalid, for another Generator Version, or has bad params.</summary>
    public const string InvalidLevelRecipe = "TAE8944";

    /// <summary>A Critical Data payload failed validation or is larger than <c>Generation:MaxPayloadBytes</c>.</summary>
    public const string InvalidCriticalData = "TAE8945";

    /// <summary>A Critical Generator threw.</summary>
    public const string CriticalGeneratorFailed = "TAE8946";

    /// <summary>A critical step ran longer than <c>Generation:StepTimeout</c>.</summary>
    public const string CriticalGenerationTimeout = "TAE8947";

    /// <summary><c>CriticalParams</c> from a connection without Project editor rights.</summary>
    public const string CriticalPreviewForbidden = "TAE8948";

    /// <summary><c>CriticalParams</c> for a Level other than the Room's.</summary>
    public const string CriticalPreviewWrongLevel = "TAE8949";

    /// <summary>A Chunk request in a Room that is not an Open World Room, or an unknown world in the HTTP API (M13).</summary>
    public const string NotOpenWorld = "TAE8950";

    /// <summary>An <c>EditKitPiece</c> or <c>EditTerrain</c> refused by <c>OpenWorld:EditPermission</c>.</summary>
    public const string EditNotAllowed = "TAE8951";

    /// <summary>An edit beyond <c>OpenWorld:EditsPerSecond</c> for the Account.</summary>
    public const string EditRateLimited = "TAE8952";

    /// <summary>An edit touching a Chunk that is not Active with Critical Data.</summary>
    public const string ChunkNotLoaded = "TAE8953";

    /// <summary>A terrain brush or Kit Piece edit that fails validation.</summary>
    public const string InvalidEdit = "TAE8954";

    /// <summary>A pinned Generator Version that is not registered.</summary>
    public const string PinnedGeneratorVersionMissing = "TAE8955";

    /// <summary>A Chunk request outside the Open World's bounds.</summary>
    public const string ChunkOutOfBounds = "TAE8956";

    /// <summary>Writing a compacted Edit Layer failed; the unfolded layer is kept.</summary>
    public const string EditCompactionFailed = "TAE8957";

    /// <summary>A Level change in an Open World Room.</summary>
    public const string OpenWorldLevelChange = "TAE8958";

    /// <summary>Loading a Chunk slot's Edit Layer, Entities or Critical Data failed.</summary>
    public const string ChunkLoadFailed = "TAE8959";

    /// <summary>Upgrading a Chunk to the Recipe's current Generator Versions failed.</summary>
    public const string ChunkUpgradeFailed = "TAE8960";

    /// <summary>Invalid <c>ToyArt:OpenWorld</c> options at startup.</summary>
    public const string InvalidOpenWorldOptions = "TAE8961";

    /// <summary>A Chunk request beyond the low-detail radius plus <c>OpenWorld:RequestSlack</c>.</summary>
    public const string ChunkRequestOutOfRange = "TAE8962";

    /// <summary>A Chunk request while <c>OpenWorld:MaxQueuedRequests</c> wants are queued.</summary>
    public const string ChunkRequestQueueFull = "TAE8963";

    /// <summary>An <c>AddLocalPlayer</c> refused because the Room has no free seat (M20 §11.3).</summary>
    public const string LocalPlayerRoomFull = "TAE8964";

    /// <summary>A malformed Local Player request: a slot already seated, or more than 4 Players on one connection.</summary>
    public const string LocalPlayerMalformed = "TAE8965";

    /// <summary>A <c>PickUp</c> or <c>Defeat</c> of an Entity that is gone (or picked up this Tick) (M16 §18.3).</summary>
    public const string PickupGone = "TAE8966";

    /// <summary>A pickup, dialogue speaker or build position beyond its range of the Player Character (M16 §18.3).</summary>
    public const string TooFar = "TAE8967";

    /// <summary>A <c>PickUp</c> of an Entity whose content has no <c>collectible</c> (M16 §18.3).</summary>
    public const string NotCollectible = "TAE8968";

    /// <summary>A <c>ChooseDialogue</c> naming a dialogue document that does not exist (M16 §18.3).</summary>
    public const string UnknownDialogue = "TAE8969";

    /// <summary>A <c>ChooseDialogue</c> naming a node or choice the document does not have (M16 §18.3).</summary>
    public const string UnknownDialogueChoice = "TAE8970";

    /// <summary>A <c>ChooseDialogue</c> whose choice conditions fail on the server's Flags (M16 §18.3).</summary>
    public const string DialogueConditionsFailed = "TAE8971";

    /// <summary>A <c>BuildPlace</c> of a Prefab not registered with <c>AddBuildable</c> (M16 §18.3).</summary>
    public const string NotBuildable = "TAE8972";

    /// <summary>A <c>BuildRemove</c> of an Entity Build Mode did not place (M16 §18.3).</summary>
    public const string NotRemovable = "TAE8973";

    /// <summary>A <c>Defeat</c> by a Player who does not own the Entity (M16 §18.3).</summary>
    public const string DefeatNotOwner = "TAE8974";

    /// <summary>An invalid Flag name, or more than 256 Flags in a scope (M16 §18.3).</summary>
    public const string InvalidFlag = "TAE8975";

    /// <summary><c>Transformations.Start</c> with a transformation document that does not exist (M16 §18.3).</summary>
    public const string UnknownWorldTransformation = "TAE8976";

    /// <summary>A Level <c>spawner</c> entry the server cannot read (logged, the Spawner is skipped) (M16 §18.3).</summary>
    public const string InvalidSpawner = "TAE8977";

    /// <summary>The client's engine version differs from the server's (<c>Refused.code</c>, M17 §4.3).</summary>
    public const string EngineVersionMismatch = "TAE8978";
}
