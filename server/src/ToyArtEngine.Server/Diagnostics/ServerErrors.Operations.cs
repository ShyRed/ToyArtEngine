using System.Globalization;

namespace ToyArtEngine.Server.Diagnostics;

/// <summary>
/// Operations errors (M17 contract §16): the admin API (TAE8510–TAE8514), backups and restore
/// (TAE8515–TAE8518), Project Archives (TAE8519, TAE8520) and the engine version check of the
/// handshake (TAE8978). Messages never contain an Admin API Key or another secret (invariant I2).
/// </summary>
internal static partial class ServerErrors
{
    /// <summary>TAE8510: <c>ToyArt:Admin:Port</c> is not the port of any bound address.</summary>
    /// <param name="port">The configured admin port.</param>
    /// <returns>The error (logged after start).</returns>
    public static ToyArtException AdminPortNotBound(int port) => new(
        ToyArtErrorCodes.AdminPortNotBound,
        "Admin port not bound",
        string.Create(CultureInfo.InvariantCulture, $"ToyArt:Admin:Port {port} is not in Urls, so no admin route can be reached."),
        "With Admin:Port set, admin routes answer only on connections to that local port (ADR 0112).",
        string.Create(CultureInfo.InvariantCulture, $"Add an address with that port to Urls, e.g. http://127.0.0.1:{port}, or remove Admin:Port."));

    /// <summary>TAE8511: an <c>X-ToyArt-Admin-Key</c> header that matches no configured key.</summary>
    /// <returns>The error (401).</returns>
    public static ToyArtException AdminApiKeyRejected() => new(
        ToyArtErrorCodes.AdminApiKeyRejected,
        "Admin API Key rejected",
        "The X-ToyArt-Admin-Key header matches no Admin API Key.",
        "Admin routes accept an admin Account's access token or a key from ToyArt:Admin:ApiKeys (ADR 0112).",
        "Send a configured key, or sign in with an Account that has the admin role and send its access token.");

    /// <summary>TAE8512: an admin request that fails validation; the problems name the field path.</summary>
    /// <returns>The error (422).</returns>
    public static ToyArtException InvalidAdminRequest() => new(
        ToyArtErrorCodes.InvalidAdminRequest,
        "Invalid admin request",
        "The admin request is not valid.",
        "Admin routes check every body and query field before they change anything (M17 contract §7.2).",
        "Fix each listed field and send the request again.");

    /// <summary>TAE8513: an admin Room route naming a Room, or a Player in it, that does not exist.</summary>
    /// <param name="roomId">The Room id of the request.</param>
    /// <param name="playerId">The Player id of the request, if it named one.</param>
    /// <returns>The error (404).</returns>
    public static ToyArtException RoomOrPlayerNotFound(string roomId, int? playerId = null) => new(
        ToyArtErrorCodes.RoomOrPlayerNotFound,
        "Room or Player not found",
        playerId is { } player
            ? string.Create(CultureInfo.InvariantCulture, $"The Room \"{roomId}\" has no Player {player}, or does not exist.")
            : $"No Room \"{roomId}\" exists.",
        "Rooms close when their last Player leaves, and Players leave at any time.",
        "List the current Rooms with GET /api/admin/rooms and use an id from there.");

    /// <summary>TAE8514: the Player was removed by an admin (the text of <c>Disconnect</c>).</summary>
    /// <param name="reason">The admin's reason, or null for the default text.</param>
    /// <returns>The error.</returns>
    public static ToyArtException KickedByAdmin(string? reason) => new(
        ToyArtErrorCodes.KickedByAdmin,
        "Kicked by an admin",
        string.IsNullOrWhiteSpace(reason) ? "Removed by an admin." : reason,
        "A server operator removed this Player from the Room.",
        "Join again, or contact the server operator.");

    /// <summary>TAE8515: a backup could not be written; the incomplete folder was removed.</summary>
    /// <param name="backupName">The backup folder name.</param>
    /// <param name="problem">What went wrong (no secrets).</param>
    /// <returns>The error (500).</returns>
    public static ToyArtException BackupFailed(string backupName, string problem) => new(
        ToyArtErrorCodes.BackupFailed,
        "Backup failed",
        $"The backup {backupName} failed: {problem}.",
        "A backup copies the database and the blobs it references into Backups:Directory (ADR 0113).",
        "Check free disk space and write permission on Backups:Directory, then run POST /api/admin/backups again.");

    /// <summary>TAE8516: a backup was requested while another one runs.</summary>
    /// <returns>The error (409).</returns>
    public static ToyArtException BackupAlreadyRunning() => new(
        ToyArtErrorCodes.BackupAlreadyRunning,
        "Backup already running",
        "A backup is already running.",
        "One backup runs at a time, scheduled or requested.",
        "Wait for it to finish (GET /api/admin/backups lists it), then request another one if needed.");

    /// <summary>TAE8517: <c>Backups:RestoreFrom</c> could not be restored; no database was left behind.</summary>
    /// <param name="source">The configured backup folder.</param>
    /// <param name="problem">What went wrong.</param>
    /// <returns>The error (startup).</returns>
    public static ToyArtException RestoreFailed(string source, string problem) => new(
        ToyArtErrorCodes.RestoreFailed,
        "Restore failed",
        $"The backup {source} could not be restored: {problem}.",
        "A restore needs a complete backup folder (backup.json, the database and its blobs) and runs before migrations (ADR 0113).",
        "Point ToyArt:Backups:RestoreFrom at a complete backup folder, or remove it to start with an empty database.");

    /// <summary>TAE8518: <c>Backups:RestoreFrom</c> is set but the database file exists.</summary>
    /// <param name="source">The configured backup folder.</param>
    /// <param name="databasePath">The existing database file.</param>
    /// <returns>The error (logged as a warning; the server starts with the existing database).</returns>
    public static ToyArtException RestoreSkipped(string source, string databasePath) => new(
        ToyArtErrorCodes.RestoreSkipped,
        "Restore skipped: the database exists",
        $"The backup {source} was not restored because {databasePath} exists.",
        "A restore never overwrites a database (invariant I4).",
        "Remove ToyArt:Backups:RestoreFrom, or move the database file away and start again to restore.");

    /// <summary>TAE8519: a Project Archive that fails validation; the problems name the entry path.</summary>
    /// <param name="problem">The first problem, for logs and exceptions.</param>
    /// <returns>The error (422).</returns>
    public static ToyArtException InvalidProjectArchive(string problem) => new(
        ToyArtErrorCodes.InvalidProjectArchive,
        "Invalid Project Archive",
        $"The Project Archive was not imported: {problem}.",
        "An import is all-or-nothing on validation; an invalid archive changes nothing (invariant I5).",
        "Export the archive again from a ToyArtEngine server (GET /api/admin/projects/{projectId}/export) and import that file unchanged.");

    /// <summary>TAE8520: a Project Archive larger than <c>Admin:MaxImportBytes</c>.</summary>
    /// <param name="limitBytes">The configured limit.</param>
    /// <returns>The error (413).</returns>
    public static ToyArtException ProjectArchiveTooLarge(long limitBytes) => new(
        ToyArtErrorCodes.ProjectArchiveTooLarge,
        "Project Archive too large",
        string.Create(CultureInfo.InvariantCulture, $"The Project Archive is larger than {limitBytes} bytes."),
        "ToyArt:Admin:MaxImportBytes limits the size of an import.",
        "Raise ToyArt:Admin:MaxImportBytes on the importing server.");

    /// <summary>TAE8978: the client's engine version differs from the server's.</summary>
    /// <param name="clientVersion">The client's engine version (build metadata removed).</param>
    /// <param name="serverVersion">The server's engine version.</param>
    /// <returns>The error (its text is the <c>Refused.message</c>).</returns>
    public static ToyArtException EngineVersionMismatch(string clientVersion, string serverVersion) => new(
        ToyArtErrorCodes.EngineVersionMismatch,
        "Engine version mismatch",
        $"This client is version {clientVersion}; the server runs {serverVersion}.",
        "Client and server of a Game must come from the same engine release (ADR 0111).",
        "Reload the page to get the matching client.");
}
