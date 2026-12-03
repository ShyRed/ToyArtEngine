using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

// M13 seed (contract §11, §13, §14): the Room commands of Open World Rooms. Connections post the
// Chunk requests; background tasks (slot loads, generation, compaction writes, upgrades) post their
// results, so the Room thread never touches SQLite, never generates and never waits (invariant 4).
// Stream A applies the first four (Room.OpenWorld*.cs), stream B the last two (Room.WorldEdits.cs).

/// <summary>A <c>ChunkRequest</c> from a member's connection (M13 §12.1); the Room checks and queues each want.</summary>
/// <param name="Player">The requesting Player.</param>
/// <param name="Client">Its connection (<c>ChunkRefused</c> and replies go back on it).</param>
/// <param name="Message">The decoded message (at most 32 wants).</param>
internal sealed record ChunkRequestCommand(Player Player, IRoomClient Client, ChunkRequest Message) : PlayerCommand(Player);

/// <summary>A <c>ChunkRelease</c> (M13 §12.2): drops the member's subscriptions and queued wants of those Chunks.</summary>
/// <param name="Player">The releasing Player.</param>
/// <param name="Message">The decoded message (at most 512 Chunks).</param>
internal sealed record ChunkReleaseCommand(Player Player, ChunkRelease Message) : PlayerCommand(Player);

/// <summary>
/// A Chunk slot's stored state, loaded on a background task (<c>IWorldStore.LoadChunkAsync</c>, M13
/// §11.2): its Edit Layer ops, <c>edit_chunks</c> row and persistent Entities, or the failure (TAE8959).
/// </summary>
/// <param name="Chunk">The Chunk.</param>
/// <param name="Load">The slot's load serial when the load started (a stale load is ignored).</param>
/// <param name="Ops">The Chunk's Edit Layer ops in seq order (empty on failure).</param>
/// <param name="Info">The Chunk's <c>edit_chunks</c> row (all zero when it has none).</param>
/// <param name="Entities">The Chunk's persistent Entities.</param>
/// <param name="ErrorMessage">The failure's message; null on success.</param>
internal sealed record ChunkLoadedCommand(
    ChunkKey Chunk, long Load, IReadOnlyList<EditOperation> Ops, EditChunkInfo Info, IReadOnlyList<PersistedEntity> Entities, string? ErrorMessage) : RoomCommand;

/// <summary>
/// A Chunk slot's Critical Data, produced through the generation service with the pinned Generator
/// Versions (M13 §11.2, §14.2), or the failure the Room answers with <c>CriticalUnavailable</c>.
/// </summary>
/// <param name="Chunk">The Chunk.</param>
/// <param name="Load">The slot's load serial when the generation was asked for.</param>
/// <param name="Revision">The Chunk's Critical Data revision (<c>edit_chunks.revision</c>, 1 unless upgraded).</param>
/// <param name="Result">The outputs or the failure (e.g. TAE8955).</param>
internal sealed record ChunkCriticalReadyCommand(ChunkKey Chunk, long Load, uint Revision, CriticalLoadResult Result) : RoomCommand;

/// <summary>
/// The writer stored (or failed to store, TAE8957) a Chunk's compacted Edit Layer (M13 §13.5); on
/// failure the unfolded layer stays and is retried at the next flush.
/// </summary>
/// <param name="Chunk">The Chunk.</param>
/// <param name="CompactedThrough">The last folded sequence number that was written.</param>
/// <param name="ErrorMessage">The failure's message; null on success.</param>
internal sealed record ChunkCompactedCommand(ChunkKey Chunk, uint CompactedThrough, string? ErrorMessage) : RoomCommand;

/// <summary>
/// A Chunk was regenerated with new Generator Versions by an upgrade (M13 §14.3): if its slot is
/// Active, the Room pushes <c>CriticalData</c> with the new revision to its subscribers.
/// </summary>
/// <param name="Chunk">The Chunk.</param>
/// <param name="Revision">The new revision.</param>
/// <param name="Result">The new outputs.</param>
internal sealed record ChunkUpgradedCommand(ChunkKey Chunk, uint Revision, CriticalChunkResult Result) : RoomCommand;
