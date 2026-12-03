using ToyArtEngine.Protocol;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Gameplay;

/// <summary>One Edit Layer operation of a Game World (M10 contract §10.4, PROC-27).</summary>
/// <param name="Chunk">The Chunk it belongs to.</param>
/// <param name="Seq">The per-Chunk sequence number (from 1).</param>
/// <param name="Kind">place, remove, modify, terrain or kitPiece (M13 §13).</param>
/// <param name="StableId">The Stable ID it places, removes or modifies.</param>
/// <param name="Prefab">The placed Prefab ("" for remove and modify).</param>
/// <param name="Position">The placed position in metres (place only).</param>
/// <param name="Rotation">The placed rotation (place only).</param>
/// <param name="Components">Component blobs (save encoding) by Component name.</param>
public sealed record EditOperation(
    ChunkKey Chunk, uint Seq, EditOpKind Kind, string StableId, string Prefab, Vector3d? Position, QuaternionD? Rotation, IReadOnlyDictionary<string, byte[]> Components)
{
    /// <summary>Kind <c>terrain</c>: this Chunk's part of a brush (sparse mm deltas and paint, M13 §13.3); null otherwise.</summary>
    public TerrainEditDelta? Terrain { get; init; }

    /// <summary>Kind <c>kitPiece</c>: the Kit Piece cell set or cleared (M13 §13.4); null otherwise.</summary>
    public KitPieceEdit? KitPiece { get; init; }
}

/// <summary>A terrain brush (M13 contract §13.1, §13.3, EDT-10), in metres.</summary>
/// <param name="Mode">raise, lower, smooth, flatten or paint.</param>
/// <param name="Center">The brush centre as a World Position in metres (y ignored).</param>
/// <param name="Radius">The radius in metres (at most <c>OpenWorld:MaxBrushRadius</c>).</param>
/// <param name="Strength">raise/lower: the height change at the centre in metres; smooth/flatten: 0..1 of the way to the target.</param>
/// <param name="Target">flatten: the absolute target height in metres; ignored otherwise.</param>
/// <param name="Material">paint: the material name; "" otherwise.</param>
public sealed record TerrainBrush(TerrainBrushMode Mode, Vector3d Center, double Radius, double Strength, double Target = 0, string Material = "");

/// <summary>One Kit Piece cell in a Chunk (M13 contract §13.1, §13.4).</summary>
/// <param name="Kit">The Kit Set name (kitPiece Generator Preset).</param>
/// <param name="CellSize">The cell edge in metres.</param>
/// <param name="LayerHeight">The layer height in metres.</param>
/// <param name="X">The cell column in the Chunk (0 ≤ x &lt; 64 m / cell size).</param>
/// <param name="Y">The layer.</param>
/// <param name="Z">The cell row in the Chunk (0 ≤ z &lt; 64 m / cell size).</param>
/// <param name="Piece">"auto" or a Kit Piece kind.</param>
/// <param name="Rotation">Quarter turns 0..3.</param>
public sealed record KitPieceCell(string Kit, double CellSize, double LayerHeight, int X, int Y, int Z, string Piece = "auto", int Rotation = 0);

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

    /// <summary>
    /// Runs a brush (M13 §13.3); returns the ops it wrote, one per touched Chunk (empty when nothing
    /// changed). Rule Handlers skip the permission and quota of §13.2.
    /// </summary>
    /// <param name="brush">The brush.</param>
    /// <returns>The written ops.</returns>
    /// <exception cref="ToyArtEngine.Server.Diagnostics.ToyArtException">TAE8953 when a touched Chunk is not Active with Critical Data; TAE8954 when the brush is invalid; nothing changed.</exception>
    IReadOnlyList<EditOperation> Terrain(TerrainBrush brush);

    /// <summary>Sets one Kit Piece cell in a Chunk (M13 §13.4).</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="cell">The cell and its piece.</param>
    /// <returns>The written op.</returns>
    /// <exception cref="ToyArtEngine.Server.Diagnostics.ToyArtException">TAE8953 or TAE8954; nothing changed.</exception>
    EditOperation PlaceKitPiece(ChunkKey chunk, KitPieceCell cell);

    /// <summary>Clears one Kit Piece cell (M13 §13.4).</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="cell">The cell (its piece and rotation are ignored).</param>
    /// <returns>The written op, or null when the cell was empty.</returns>
    /// <exception cref="ToyArtEngine.Server.Diagnostics.ToyArtException">TAE8953 or TAE8954; nothing changed.</exception>
    EditOperation? RemoveKitPiece(ChunkKey chunk, KitPieceCell cell);
}
