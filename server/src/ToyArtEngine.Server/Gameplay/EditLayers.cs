using ToyArtEngine.Protocol;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Gameplay;

/// <summary>One Edit Layer operation of a Game World (M10 contract §10.4, PROC-27).</summary>
/// <param name="Chunk">The Chunk it belongs to.</param>
/// <param name="Seq">The per-Chunk sequence number (from 1).</param>
/// <param name="Kind">place, remove, modify (terrain and kitPiece are reserved).</param>
/// <param name="StableId">The Stable ID it places, removes or modifies.</param>
/// <param name="Prefab">The placed Prefab ("" for remove and modify).</param>
/// <param name="Position">The placed position in metres (place only).</param>
/// <param name="Rotation">The placed rotation (place only).</param>
/// <param name="Components">Component blobs (save encoding) by Component name.</param>
public sealed record EditOperation(
    ChunkKey Chunk, uint Seq, EditOpKind Kind, string StableId, string Prefab, Vector3d? Position, QuaternionD? Rotation, IReadOnlyDictionary<string, byte[]> Components);

/// <summary>
/// The Edit Layers of the Room's Game World: sequenced per-Chunk op lists applied at once by the
/// Room, replicated to every member and persisted by the writer (ADR 0075). Room thread only.
/// </summary>
public interface IEditLayers
{
    /// <summary>Places a Prefab instance; returns its Stable ID (generated <c>e-&lt;base32&gt;</c> unless given).</summary>
    /// <param name="prefab">The Prefab's Asset ID.</param>
    /// <param name="position">The position in metres.</param>
    /// <param name="rotation">The rotation (identity when null).</param>
    /// <param name="stableId">The Stable ID to use, or null for a new one.</param>
    /// <param name="components">Component blobs (save encoding) by name.</param>
    /// <returns>The Stable ID.</returns>
    /// <exception cref="ToyArtEngine.Server.Diagnostics.ToyArtException">TAE8940 when the op's Chunk already holds <c>Persistence:MaxEditOpsPerChunk</c> ops; nothing changed.</exception>
    string Place(string prefab, Vector3d position, QuaternionD? rotation = null, string? stableId = null, IReadOnlyDictionary<string, byte[]>? components = null);

    /// <summary>Removes a Level or placed Entity by Stable ID.</summary>
    /// <param name="stableId">The Stable ID.</param>
    /// <returns>False when unknown.</returns>
    /// <exception cref="ToyArtEngine.Server.Diagnostics.ToyArtException">TAE8940 when the op's Chunk already holds <c>Persistence:MaxEditOpsPerChunk</c> ops; nothing changed.</exception>
    bool Remove(string stableId);

    /// <summary>Sets Component blobs (save encoding) on a Level or placed Entity.</summary>
    /// <param name="stableId">The Stable ID.</param>
    /// <param name="components">Blobs by Component name.</param>
    /// <returns>False when unknown.</returns>
    /// <exception cref="ToyArtEngine.Server.Diagnostics.ToyArtException">TAE8940 when the op's Chunk already holds <c>Persistence:MaxEditOpsPerChunk</c> ops; nothing changed.</exception>
    bool Modify(string stableId, IReadOnlyDictionary<string, byte[]> components);

    /// <summary>Every op in Chunk, then seq order.</summary>
    IReadOnlyList<EditOperation> All { get; }
}
