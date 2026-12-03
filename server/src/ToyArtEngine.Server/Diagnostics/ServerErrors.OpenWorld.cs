using System.Globalization;

namespace ToyArtEngine.Server.Diagnostics;

/// <summary>
/// Open World errors (M13 contract §18): Chunk requests and their limits, edits and their
/// permission and quota, compaction, Chunk loads, Generator Version pins and upgrades, and the
/// <c>ToyArt:OpenWorld</c> options. They travel in the server log, as the <c>code</c> of
/// <c>ChunkRefused</c>, as Game errors of <c>EditKitPiece</c> and <c>EditTerrain</c>, and as HTTP
/// problems of the world endpoints.
/// </summary>
internal static partial class ServerErrors
{
    /// <summary>TAE8950: a Chunk request outside an Open World Room, or an unknown world id.</summary>
    public static ToyArtException NotOpenWorld(string what) => new(
        ToyArtErrorCodes.NotOpenWorld,
        "Not an Open World",
        $"{what} is not an Open World.",
        "Chunk requests and the world endpoints serve Open World Levels only (a Level with settings.openWorld, ADR 0086).",
        "Request Chunks only after RoomJoined carried openWorld, and use the Game World id of a running or stored Open World.");

    /// <summary>TAE8951: an edit refused by <c>OpenWorld:EditPermission</c>.</summary>
    public static ToyArtException EditNotAllowed(string permission) => new(
        ToyArtErrorCodes.EditNotAllowed,
        "Edits not allowed",
        $"This Player may not edit the Game World (OpenWorld:EditPermission is {permission}).",
        "ToyArt:OpenWorld:EditPermission decides who may build and sculpt: Players, Editors (Project editors) or None.",
        "Sign in with an Account allowed to edit, or change ToyArt:OpenWorld:EditPermission.");

    /// <summary>TAE8952: an edit beyond the Account's quota.</summary>
    public static ToyArtException EditRateLimited(int editsPerSecond) => new(
        ToyArtErrorCodes.EditRateLimited,
        "Edit rate limited",
        string.Create(CultureInfo.InvariantCulture, $"More than {editsPerSecond} edits per second from this Account."),
        "Each Account may send ToyArt:OpenWorld:EditsPerSecond edits per second (burst equal to the rate), so one client cannot flood the Edit Layer.",
        "Send edits at most at the advertised rate (OpenWorldInfo.editsPerSecond); the terrain brush already does.");

    /// <summary>TAE8953: an edit touching a Chunk that is not Active with Critical Data.</summary>
    public static ToyArtException ChunkNotLoaded(string chunk) => new(
        ToyArtErrorCodes.ChunkNotLoaded,
        "Chunk not loaded",
        $"The edit touches Chunk {chunk}, which is not loaded with Critical Data on the server.",
        "Edits are computed on the server from the Chunk's generated terrain and Edit Layer, which exist only while the Chunk is Active.",
        "Edit near a Player, where Chunks are loaded; retry once the Chunk's Critical Data has arrived.");

    /// <summary>TAE8954: a terrain brush or Kit Piece edit that fails validation.</summary>
    public static ToyArtException InvalidEdit(string reason) => new(
        ToyArtErrorCodes.InvalidEdit,
        "Invalid edit",
        $"The edit is invalid: {reason}.",
        "Brushes have a radius of at most OpenWorld:MaxBrushRadius and keep heights within ±100 m of the generated terrain; Kit Piece cells lie inside their Chunk with a known kind.",
        "Fix the listed value; nothing was written.");

    /// <summary>TAE8955: a pinned Generator Version that is not registered.</summary>
    public static ToyArtException PinnedGeneratorVersionMissing(string step, string generator, int version) => new(
        ToyArtErrorCodes.PinnedGeneratorVersionMissing,
        "Pinned Generator Version missing",
        string.Create(CultureInfo.InvariantCulture, $"Step \"{step}\" is pinned to {generator}@{version}, which this server does not register."),
        "Open Worlds keep the Generator Versions they were generated with (ADR 0090); there is no fallback to another version.",
        "Keep registering the old Generator Version, or upgrade the Chunks (POST /api/worlds/{worldId}/upgrade).");

    /// <summary>TAE8956: a Chunk request outside the Open World's bounds.</summary>
    public static ToyArtException ChunkOutOfBounds(string chunk) => new(
        ToyArtErrorCodes.ChunkOutOfBounds,
        "Chunk outside the Game World bounds",
        $"Chunk {chunk} lies outside settings.openWorld.bounds.",
        "A bounded Open World has no Chunks outside its bounds.",
        "Request only Chunks inside OpenWorldInfo's bounds.");

    /// <summary>TAE8957: writing a compacted Edit Layer failed.</summary>
    public static ToyArtException EditCompactionFailed(string chunk, string reason) => new(
        ToyArtErrorCodes.EditCompactionFailed,
        "Edit compaction failed",
        $"The compacted Edit Layer of Chunk {chunk} could not be written: {reason}.",
        "Compaction replaces a Chunk's rows in one transaction; on failure the unfolded layer stays and is retried at the next flush.",
        "Check the database (disk space, locks); the server log has the exception.");

    /// <summary>TAE8958: a Level change in an Open World Room.</summary>
    public static ToyArtException OpenWorldLevelChange(string level) => new(
        ToyArtErrorCodes.OpenWorldLevelChange,
        "Level change not available in an Open World",
        $"The Open World Room of {level} cannot change Level.",
        "An Open World Room hosts one Open World for every Player in it; it never switches Level.",
        "Leave the Room and join another Level's Room instead.");

    /// <summary>TAE8958: a Room on a Level asked to change to an Open World Level (its Game World has one Room, ADR 0086).</summary>
    public static ToyArtException LevelChangeIntoOpenWorld(string level) => new(
        ToyArtErrorCodes.OpenWorldLevelChange,
        "Level change into an Open World",
        $"The Level \"{level}\" is an Open World; a Room cannot change to it.",
        "Every Open World Level has exactly one Room, which alone writes its Game World; a second Room changing to it would write the same Chunks.",
        "Have the Players leave and join the Open World Level instead (its Room opens on the first join).");

    /// <summary>TAE8959: loading a Chunk slot failed.</summary>
    public static ToyArtException ChunkLoadFailed(string chunk, string reason) => new(
        ToyArtErrorCodes.ChunkLoadFailed,
        "Chunk load failed",
        $"Chunk {chunk} could not be loaded: {reason}.",
        "A Chunk slot loads its Edit Layer and persistent Entities from the database and its Critical Data from the cache or a Generator; the slot retries on the next request.",
        "Check the database and the Generator named in the server log.");

    /// <summary>TAE8960: upgrading a Chunk failed.</summary>
    public static ToyArtException ChunkUpgradeFailed(string chunk, string reason) => new(
        ToyArtErrorCodes.ChunkUpgradeFailed,
        "Chunk upgrade failed",
        $"Chunk {chunk} could not be upgraded: {reason}.",
        "An upgrade regenerates each Chunk with the Recipe's current Generator Versions; failures are collected per Chunk without stopping the others.",
        "Fix the Generator or Recipe named in the reason and upgrade the failed Chunks again.");

    /// <summary>TAE8961: invalid <c>ToyArt:OpenWorld</c> options; <paramref name="problems"/> are <c>- path: message</c> lines.</summary>
    public static ToyArtException InvalidOpenWorldOptions(IEnumerable<string> problems) => new(
        ToyArtErrorCodes.InvalidOpenWorldOptions,
        "Invalid Open World options",
        "The \"ToyArt:OpenWorld\" configuration section is invalid:\n" + string.Join('\n', problems),
        "The server stops at startup rather than host Open Worlds with limits it cannot enforce.",
        "Fix every listed key in appsettings.json, environment variables (TOYART__OPENWORLD__…) or the AddToyArtEngine callback.");

    /// <summary>TAE8962: a Chunk request beyond the low-detail radius plus the slack.</summary>
    public static ToyArtException ChunkRequestOutOfRange(string chunk, int distance, int limit) => new(
        ToyArtErrorCodes.ChunkRequestOutOfRange,
        "Chunk request out of range",
        string.Create(CultureInfo.InvariantCulture, $"Chunk {chunk} is {distance} Chunks from the Player; at most {limit} may be requested."),
        "The server checks every request against the Player's server-known Chunk, so a client cannot read the whole Game World (SEC-17).",
        "Request only Chunks within the low-detail radius plus OpenWorldInfo.requestSlack.");

    /// <summary>TAE8963: a Chunk request while the queue is full.</summary>
    public static ToyArtException ChunkRequestQueueFull(int queued) => new(
        ToyArtErrorCodes.ChunkRequestQueueFull,
        "Chunk request queue full",
        string.Create(CultureInfo.InvariantCulture, $"This connection already has {queued} Chunk requests queued."),
        "Each connection may queue OpenWorld:MaxQueuedRequests wants; replies are paced per Tick.",
        "Keep fewer requests outstanding (the client keeps at most MAX_OUTSTANDING_CHUNK_REQUESTS) and release Chunks it no longer needs.");
}
