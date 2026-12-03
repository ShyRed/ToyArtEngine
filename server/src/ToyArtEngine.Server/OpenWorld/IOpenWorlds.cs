using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.OpenWorld;

/// <summary>
/// The server's Open Worlds (M13 contract §11.4, ADR 0086): the running Open World Rooms, the Chunks
/// of a Game World for the editor's World Map, and explicit Generator Version upgrades (ADR 0090).
/// Resolve it from DI; every member is thread-safe.
/// </summary>
public interface IOpenWorlds
{
    /// <summary>Running Open World Rooms.</summary>
    /// <returns>One status per running Open World Room.</returns>
    IReadOnlyList<OpenWorldStatus> List();

    /// <summary>Every Chunk the Game World has generated, edited or loaded, with its state (map view).</summary>
    /// <param name="worldId">The Game World id (the Open World Level key).</param>
    /// <param name="ct">Cancels the read.</param>
    /// <returns>The Chunks, sorted by Chunk Key.</returns>
    /// <exception cref="ToyArtEngine.Server.Diagnostics.ToyArtException">TAE8950 for an unknown or non-Open-World id.</exception>
    Task<IReadOnlyList<OpenWorldChunkStatus>> ChunksAsync(string worldId, CancellationToken ct);

    /// <summary>Moves Chunks (null = every generated Chunk) to the Recipe's current Generator Versions (§14.3).</summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="chunks">The Chunks to upgrade, or null for every generated Chunk.</param>
    /// <param name="ct">Cancels the upgrade between Chunks.</param>
    /// <returns>How many Chunks were upgraded or failed (TAE8960 per failure).</returns>
    /// <exception cref="ToyArtEngine.Server.Diagnostics.ToyArtException">TAE8950 for an unknown or non-Open-World id.</exception>
    Task<OpenWorldUpgradeResult> UpgradeAsync(string worldId, IReadOnlyList<ChunkKey>? chunks, CancellationToken ct);
}

/// <summary>One running Open World Room.</summary>
/// <param name="WorldId">The Game World id.</param>
/// <param name="Level">The Open World Level key.</param>
/// <param name="RoomId">The Room id.</param>
/// <param name="Players">Players in the Room.</param>
/// <param name="ActiveChunks">Chunk slots that are Active.</param>
/// <param name="IdleChunks">Chunk slots that are Idle (evicted after <c>OpenWorld:ChunkEvictAfter</c>).</param>
public sealed record OpenWorldStatus(string WorldId, string Level, string RoomId, int Players, int ActiveChunks, int IdleChunks);

/// <summary>The state of one Chunk of an Open World on the server (SRV-35).</summary>
public enum OpenWorldChunkState
{
    /// <summary>Not in memory (only stored).</summary>
    Evicted,

    /// <summary>Its Edit Layer, Entities and Critical Data are being loaded.</summary>
    Loading,

    /// <summary>Subscribed, near a Player Character or holding an owned Entity.</summary>
    Active,

    /// <summary>Loaded but unused; evicted after <c>OpenWorld:ChunkEvictAfter</c>.</summary>
    Idle,
}

/// <summary>One Chunk of an Open World (World Map, <c>GET /api/worlds/{worldId}/chunks</c>).</summary>
/// <param name="Chunk">The Chunk Key.</param>
/// <param name="State">Its state on the server.</param>
/// <param name="Revision">Its Critical Data revision (1 unless upgraded).</param>
/// <param name="LastEditSeq">Its last Edit Layer sequence number (0 = no ops).</param>
/// <param name="CompactedThrough">The last folded sequence number (0 = never compacted).</param>
/// <param name="EditOps">Ops in its Edit Layer.</param>
/// <param name="GeneratorVersions">The Generator Version per critical step id it is pinned to.</param>
public sealed record OpenWorldChunkStatus(
    ChunkKey Chunk, OpenWorldChunkState State, uint Revision, uint LastEditSeq, uint CompactedThrough, int EditOps, IReadOnlyDictionary<string, int> GeneratorVersions);

/// <summary>The outcome of <see cref="IOpenWorlds.UpgradeAsync"/>.</summary>
/// <param name="Upgraded">Chunks moved to the current Generator Versions.</param>
/// <param name="Failed">Chunks that failed (TAE8960).</param>
/// <param name="Errors">One message per failure, naming the Chunk.</param>
public sealed record OpenWorldUpgradeResult(int Upgraded, int Failed, IReadOnlyList<string> Errors);
