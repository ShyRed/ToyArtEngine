using System.Globalization;

namespace ToyArtEngine.Server.Diagnostics;

/// <summary>
/// Factories for every server error (TAE85xx–89xx, M06 contract §15) and the HTTP status each code
/// answers. Titles match the headings in docs/errors.md. Messages never contain secrets (S2).
/// This file: hosting (85xx) and storage (87xx); auth in <c>ServerErrors.Auth.cs</c>, Projects and
/// Assets in <c>ServerErrors.Content.cs</c>, realtime and Rooms in <c>ServerErrors.Realtime.cs</c>,
/// Game Actions, ownership, Level flow and inventories in <c>ServerErrors.Gameplay.cs</c>, persistence
/// and shutdown in <c>ServerErrors.Persistence.cs</c>, admin, backups and Project Archives in
/// <c>ServerErrors.Operations.cs</c>.
/// </summary>
internal static partial class ServerErrors
{
    private static readonly Dictionary<string, int> StatusCodeByCode = new(StringComparer.Ordinal)
    {
        [ToyArtErrorCodes.MissingSigningKey] = 500,
        [ToyArtErrorCodes.RateLimited] = 429,
        [ToyArtErrorCodes.InvalidServerOptions] = 500,
        [ToyArtErrorCodes.UnhandledServerError] = 500,
        [ToyArtErrorCodes.UnknownApiRoute] = 404,
        [ToyArtErrorCodes.NoClientFiles] = 404,
        [ToyArtErrorCodes.ViteUnreachable] = 502,
        [ToyArtErrorCodes.AdminPortNotBound] = 500,
        [ToyArtErrorCodes.AdminApiKeyRejected] = 401,
        [ToyArtErrorCodes.InvalidAdminRequest] = 422,
        [ToyArtErrorCodes.RoomOrPlayerNotFound] = 404,
        [ToyArtErrorCodes.KickedByAdmin] = 403,
        [ToyArtErrorCodes.BackupFailed] = 500,
        [ToyArtErrorCodes.BackupAlreadyRunning] = 409,
        [ToyArtErrorCodes.RestoreFailed] = 500,
        [ToyArtErrorCodes.RestoreSkipped] = 500,
        [ToyArtErrorCodes.InvalidProjectArchive] = 422,
        [ToyArtErrorCodes.ProjectArchiveTooLarge] = 413,
        [ToyArtErrorCodes.InvalidCredentials] = 401,
        [ToyArtErrorCodes.AccountLocked] = 429,
        [ToyArtErrorCodes.WeakPassword] = 422,
        [ToyArtErrorCodes.UsernameTaken] = 409,
        [ToyArtErrorCodes.InvalidAccountField] = 422,
        [ToyArtErrorCodes.NotAuthenticated] = 401,
        [ToyArtErrorCodes.Forbidden] = 403,
        [ToyArtErrorCodes.RefreshRejected] = 401,
        [ToyArtErrorCodes.NotAGuest] = 409,
        [ToyArtErrorCodes.InvalidAccountSettings] = 422,
        [ToyArtErrorCodes.UnknownAuthProvider] = 404,
        [ToyArtErrorCodes.AccountNotFound] = 404,
        [ToyArtErrorCodes.MissingCsrfHeader] = 403,
        [ToyArtErrorCodes.MigrationFailed] = 500,
        [ToyArtErrorCodes.DatabaseNewerThanServer] = 500,
        [ToyArtErrorCodes.StorageUnavailable] = 500,
        [ToyArtErrorCodes.UploadTooLarge] = 413,
        [ToyArtErrorCodes.UploadFormatRejected] = 415,
        [ToyArtErrorCodes.ImageDimensionsRejected] = 422,
        [ToyArtErrorCodes.InvalidGltf] = 422,
        [ToyArtErrorCodes.RevisionConflict] = 409,
        [ToyArtErrorCodes.InvalidDocument] = 422,
        [ToyArtErrorCodes.DocumentNotFound] = 404,
        [ToyArtErrorCodes.InvalidAssetId] = 422,
        [ToyArtErrorCodes.UnknownProject] = 404,
        [ToyArtErrorCodes.DuplicateDocumentId] = 500,
        [ToyArtErrorCodes.AssetNotFound] = 404,
        [ToyArtErrorCodes.AssetExists] = 409,
        [ToyArtErrorCodes.PreconditionRequired] = 428,
        [ToyArtErrorCodes.InvalidFileName] = 422,
        [ToyArtErrorCodes.WebSocketOriginRefused] = 403,
        [ToyArtErrorCodes.ProtocolVersionMismatch] = 400,
        [ToyArtErrorCodes.RealtimeHandshakeFailed] = 400,
        [ToyArtErrorCodes.MessageTooLarge] = 413,
        [ToyArtErrorCodes.MessageRejected] = 400,
        [ToyArtErrorCodes.NotOwner] = 403,
        [ToyArtErrorCodes.OwnedUpdateCorrected] = 422,
        [ToyArtErrorCodes.RoomFull] = 409,
        [ToyArtErrorCodes.RoomNotFound] = 404,
        [ToyArtErrorCodes.RoomLimitReached] = 503,
        [ToyArtErrorCodes.SinglePlayerOnly] = 409,
        [ToyArtErrorCodes.ComponentBlobRejected] = 413,
        [ToyArtErrorCodes.MessageRateLimited] = 429,
        [ToyArtErrorCodes.SlowConsumer] = 503,
        [ToyArtErrorCodes.JsonDebugDisabled] = 403,
        [ToyArtErrorCodes.PlayerReplaced] = 409,
        [ToyArtErrorCodes.ShuttingDown] = 503,
        [ToyArtErrorCodes.LevelUnreadable] = 422,
        [ToyArtErrorCodes.UnknownGameTag] = 404,
        [ToyArtErrorCodes.GamePayloadMalformed] = 400,
        [ToyArtErrorCodes.GameActionRefused] = 429,
        [ToyArtErrorCodes.GameActionTimeout] = 504,
        [ToyArtErrorCodes.GameActionFailed] = 500,
        [ToyArtErrorCodes.TooManyPendingActions] = 429,
        [ToyArtErrorCodes.GameSetupInvalid] = 500,
        [ToyArtErrorCodes.NotTransferable] = 409,
        [ToyArtErrorCodes.OwnershipHeld] = 409,
        [ToyArtErrorCodes.OwnershipTooFar] = 422,
        [ToyArtErrorCodes.OwnershipCooldown] = 429,
        [ToyArtErrorCodes.ReleaseNotOwner] = 403,
        [ToyArtErrorCodes.EntityMessageDropped] = 404,
        [ToyArtErrorCodes.LevelChangeRefused] = 409,
        [ToyArtErrorCodes.InventoryInvalidSlot] = 422,
        [ToyArtErrorCodes.InventoryNotEnough] = 409,
        [ToyArtErrorCodes.InventoryFull] = 409,
        [ToyArtErrorCodes.UnknownItem] = 422,
        [ToyArtErrorCodes.PersistenceWriteFailed] = 500,
        [ToyArtErrorCodes.PersistenceLoadFailed] = 500,
        [ToyArtErrorCodes.ShutdownIncomplete] = 500,
        [ToyArtErrorCodes.EditLayerLimit] = 413,
        [ToyArtErrorCodes.LevelReadyTimeout] = 408,
        [ToyArtErrorCodes.DuplicateCriticalGenerator] = 500,
        [ToyArtErrorCodes.CriticalDataTypeNotRegistered] = 500,
        [ToyArtErrorCodes.InvalidLevelRecipe] = 422,
        [ToyArtErrorCodes.InvalidCriticalData] = 500,
        [ToyArtErrorCodes.CriticalGeneratorFailed] = 500,
        [ToyArtErrorCodes.CriticalGenerationTimeout] = 504,
        [ToyArtErrorCodes.CriticalPreviewForbidden] = 403,
        [ToyArtErrorCodes.CriticalPreviewWrongLevel] = 409,
        [ToyArtErrorCodes.NotOpenWorld] = 404,
        [ToyArtErrorCodes.EditNotAllowed] = 403,
        [ToyArtErrorCodes.EditRateLimited] = 429,
        [ToyArtErrorCodes.ChunkNotLoaded] = 409,
        [ToyArtErrorCodes.InvalidEdit] = 422,
        [ToyArtErrorCodes.PinnedGeneratorVersionMissing] = 500,
        [ToyArtErrorCodes.ChunkOutOfBounds] = 422,
        [ToyArtErrorCodes.EditCompactionFailed] = 500,
        [ToyArtErrorCodes.OpenWorldLevelChange] = 409,
        [ToyArtErrorCodes.ChunkLoadFailed] = 500,
        [ToyArtErrorCodes.ChunkUpgradeFailed] = 500,
        [ToyArtErrorCodes.InvalidOpenWorldOptions] = 500,
        [ToyArtErrorCodes.ChunkRequestOutOfRange] = 422,
        [ToyArtErrorCodes.ChunkRequestQueueFull] = 429,
        [ToyArtErrorCodes.LocalPlayerRoomFull] = 409,
        [ToyArtErrorCodes.LocalPlayerMalformed] = 400,
        [ToyArtErrorCodes.PickupGone] = 410,
        [ToyArtErrorCodes.TooFar] = 422,
        [ToyArtErrorCodes.NotCollectible] = 422,
        [ToyArtErrorCodes.UnknownDialogue] = 404,
        [ToyArtErrorCodes.UnknownDialogueChoice] = 404,
        [ToyArtErrorCodes.DialogueConditionsFailed] = 409,
        [ToyArtErrorCodes.NotBuildable] = 422,
        [ToyArtErrorCodes.NotRemovable] = 422,
        [ToyArtErrorCodes.DefeatNotOwner] = 403,
        [ToyArtErrorCodes.InvalidFlag] = 422,
        [ToyArtErrorCodes.UnknownWorldTransformation] = 404,
        [ToyArtErrorCodes.InvalidSpawner] = 422,
        [ToyArtErrorCodes.EngineVersionMismatch] = 400,
    };

    /// <summary>The HTTP status a code answers (§15); 500 for codes without one (startup-only codes).</summary>
    /// <param name="code">A TAE code.</param>
    /// <returns>The status code.</returns>
    public static int StatusCodeOf(string code) => StatusCodeByCode.GetValueOrDefault(code, 500);

    /// <summary>Every code that has a status (one per server code); tests compare it with <see cref="ToyArtErrorCodes"/>.</summary>
    public static IReadOnlyCollection<string> CodesWithStatus => StatusCodeByCode.Keys;

    /// <summary>TAE8501: no signing key outside Development/Testing.</summary>
    public static ToyArtException MissingSigningKey(string environment) => new(
        ToyArtErrorCodes.MissingSigningKey,
        "Missing signing key",
        $"ToyArt:Auth:SigningKey is not set and the environment is \"{environment}\".",
        "Access tokens are signed with this key; a random key per process would sign everyone out on every restart, so it is generated only in Development and Testing.",
        "Set TOYART__AUTH__SIGNINGKEY to the output of `openssl rand -base64 32` (or ToyArt:Auth:SigningKey in a secret store).");

    /// <summary>TAE8502: a rate-limit rejection.</summary>
    public static ToyArtException RateLimited(string policy, int retryAfterSeconds) => new(
        ToyArtErrorCodes.RateLimited,
        "Rate limited",
        string.Create(CultureInfo.InvariantCulture, $"Too many requests for the \"{policy}\" limit."),
        "The server limits requests per client and per Account to protect itself and other Players.",
        string.Create(CultureInfo.InvariantCulture, $"Retry after {retryAfterSeconds} seconds (the Retry-After header)."));

    /// <summary>TAE8503: invalid options; <paramref name="problems"/> are <c>- path: message</c> lines.</summary>
    public static ToyArtException InvalidServerOptions(IEnumerable<string> problems) => new(
        ToyArtErrorCodes.InvalidServerOptions,
        "Invalid server options",
        "The \"ToyArt\" configuration section is invalid:\n" + string.Join('\n', problems),
        "The server stops at startup rather than run half-configured (S6).",
        "Fix every listed key in appsettings.json, environment variables (TOYART__…) or the AddToyArtEngine callback.");

    /// <summary>TAE8504: an unexpected server error (details only in the server log).</summary>
    public static ToyArtException UnhandledServerError(string traceId) => new(
        ToyArtErrorCodes.UnhandledServerError,
        "Unhandled server error",
        $"The server failed to handle the request (trace {traceId}).",
        "An unexpected exception escaped an endpoint; its details are logged on the server only.",
        "Look up the trace id in the server log.");

    /// <summary>TAE8505: an <c>/api</c> path no endpoint handles.</summary>
    public static ToyArtException UnknownApiRoute(string method, string path) => new(
        ToyArtErrorCodes.UnknownApiRoute,
        "Unknown API route",
        $"{method} {path} matches no engine or Game endpoint.",
        "Paths under /api never fall back to the client page or the dev proxy.",
        "Check the method and path against the server README; Game endpoints belong under /api/game/.");

    /// <summary>TAE8506: no client to serve.</summary>
    public static ToyArtException NoClientFiles() => new(
        ToyArtErrorCodes.NoClientFiles,
        "No client files",
        "There is no client directory and no embedded client; \"/\" answers 404.",
        "Outside Development the server serves the built client itself.",
        "Run `deno task build` before publishing (the client is embedded in Release), or set ToyArt:Client:Directory.");

    /// <summary>TAE8507: the dev proxy cannot reach Vite.</summary>
    public static ToyArtException ViteUnreachable(string viteUrl) => new(
        ToyArtErrorCodes.ViteUnreachable,
        "Vite unreachable",
        $"The Development proxy cannot reach Vite at {viteUrl}.",
        "In Development every client request is forwarded to the Vite dev server.",
        "Start it (`deno task dev:vite`) or set ToyArt:Dev:ViteCommand so the server starts it.");

    /// <summary>TAE8701: a migration failed and was rolled back.</summary>
    public static ToyArtException MigrationFailed(string fileName, string sqliteMessage) => new(
        ToyArtErrorCodes.MigrationFailed,
        "Migration failed",
        $"Migration {fileName} failed and was rolled back: {sqliteMessage}",
        "Each migration runs in its own transaction; the server does not start on a partly migrated database.",
        "Fix the migration (a new numbered file, never an edit of a shipped one) or restore the database from a backup.");

    /// <summary>TAE8702: the database knows migrations this server does not.</summary>
    public static ToyArtException DatabaseNewerThanServer(IReadOnlyList<int> unknownVersions, int newestKnown) => new(
        ToyArtErrorCodes.DatabaseNewerThanServer,
        "Database newer than server",
        string.Create(CultureInfo.InvariantCulture, $"The database has migrations {string.Join(", ", unknownVersions)}; this server knows up to {newestKnown}."),
        "An older server cannot know what a newer schema means, so it refuses to touch it.",
        "Run the newer server version, or restore a backup taken before the upgrade.");

    /// <summary>TAE8703: the database or data folder cannot be created or opened.</summary>
    public static ToyArtException StorageUnavailable(string databasePath, string dataRoot, string osMessage) => new(
        ToyArtErrorCodes.StorageUnavailable,
        "Storage unavailable",
        $"Cannot create or open the database \"{databasePath}\" or the data folder \"{dataRoot}\": {osMessage}",
        "The server keeps Accounts, settings and uploads in these places and cannot run without them.",
        "Check the paths (ToyArt:Storage:DatabasePath, ToyArt:Storage:DataRoot), their permissions and free disk space.");
}
