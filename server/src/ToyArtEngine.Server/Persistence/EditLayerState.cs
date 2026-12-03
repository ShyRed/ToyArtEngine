using System.Security.Cryptography;
using System.Text.RegularExpressions;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Persistence;

/// <summary>
/// The Edit Layers of one Game World as a Room holds them (M10 contract §10.4, ADR 0075): per-Chunk,
/// append-only op lists with sequence numbers from 1, the Stable IDs placed and not removed since,
/// and the ops not yet handed to the writer. Plain data; the Room uses it on its tick thread only.
/// </summary>
/// <param name="maxOpsPerChunk">The per-Chunk limit (<c>Persistence:MaxEditOpsPerChunk</c>); more fail with TAE8940.</param>
internal sealed partial class EditLayerState(int maxOpsPerChunk)
{
    private const string Base32Alphabet = "abcdefghijklmnopqrstuvwxyz234567";
    private const int GeneratedIdLength = 16;

    private readonly SortedDictionary<ChunkKey, List<EditOperation>> _chunks = new(ChunkOrder.Instance);
    private readonly Dictionary<string, ChunkKey> _placed = new(StringComparer.Ordinal);
    private readonly Dictionary<string, ChunkKey> _homes = new(StringComparer.Ordinal);
    private readonly List<EditOperation> _unsaved = [];
    private List<EditOperation>? _all;

    /// <summary>Every op in Chunk (x, then z), then seq order.</summary>
    public IReadOnlyList<EditOperation> All => _all ??= [.. _chunks.Values.SelectMany(ops => ops)];

    /// <summary>The ops made since the last <see cref="TakeUnsaved"/> (in the order they were made).</summary>
    public int UnsavedCount => _unsaved.Count;

    /// <summary>True when <paramref name="stableId"/> was placed by an op and not removed since.</summary>
    /// <param name="stableId">The Stable ID.</param>
    /// <param name="chunk">The Chunk of its place op.</param>
    /// <returns>Whether it is placed.</returns>
    public bool TryGetPlaced(string stableId, out ChunkKey chunk)
    {
        return _placed.TryGetValue(stableId, out chunk);
    }

    /// <summary>
    /// The Chunk every op of <paramref name="stableId"/> is filed under: the Chunk of its first op in
    /// this Game World. Ops are ordered only within a Chunk (seq), so keeping all ops of one Entity in
    /// one Chunk replays them in the order they were made, wherever the Entity moved in between.
    /// </summary>
    /// <param name="stableId">The Stable ID.</param>
    /// <param name="chunk">Its home Chunk.</param>
    /// <returns>False when no op names it yet.</returns>
    public bool TryGetHomeChunk(string stableId, out ChunkKey chunk) => _homes.TryGetValue(stableId, out chunk);

    /// <summary>Adds stored ops (a Game World load); they count as saved.</summary>
    /// <param name="ops">The ops in Chunk, then seq order.</param>
    public void Load(IEnumerable<EditOperation> ops)
    {
        ArgumentNullException.ThrowIfNull(ops);
        foreach (var op in ops)
        {
            Add(op);
        }
    }

    /// <summary>Appends a new op with the Chunk's next seq; it is unsaved until <see cref="TakeUnsaved"/>.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="kind">The kind.</param>
    /// <param name="stableId">The Stable ID.</param>
    /// <param name="prefab">The Prefab (place only).</param>
    /// <param name="position">The position (place only).</param>
    /// <param name="rotation">The rotation (place only).</param>
    /// <param name="components">Component blobs by name.</param>
    /// <returns>The op.</returns>
    /// <exception cref="ToyArtException">TAE8940 when the Chunk has <c>MaxEditOpsPerChunk</c> ops.</exception>
    public EditOperation Append(
        ChunkKey chunk, EditOpKind kind, string stableId, string prefab, Vector3d? position, QuaternionD? rotation, IReadOnlyDictionary<string, byte[]> components)
    {
        var ops = _chunks.GetValueOrDefault(chunk);
        if (ops is not null && ops.Count >= maxOpsPerChunk)
        {
            throw ServerErrors.EditLayerLimit(chunk.ToString(), maxOpsPerChunk);
        }

        var op = new EditOperation(chunk, LastSeq(chunk) + 1, kind, stableId, prefab, position, rotation, components);
        Add(op);
        _unsaved.Add(op);
        CountNewOp(chunk);
        return op;
    }

    /// <summary>Hands the unsaved ops to a batch.</summary>
    /// <returns>The ops in the order they were made.</returns>
    public IReadOnlyList<EditOperation> TakeUnsaved()
    {
        EditOperation[] taken = [.. _unsaved];
        _unsaved.Clear();
        return taken;
    }

    /// <summary>Puts ops of a failed batch back in front of the unsaved ones.</summary>
    /// <param name="ops">The ops of the failed batch.</param>
    /// <remarks>
    /// Ops a compaction folded since (seq at most the Chunk's <c>compactedThrough</c>) stay out: the
    /// folded rows already hold them, and writing one again could bring back a folded place.
    /// </remarks>
    public void ReturnUnsaved(IReadOnlyList<EditOperation> ops) => _unsaved.InsertRange(0, ops.Where(op => op.Seq > CompactedThrough(op.Chunk)));

    /// <summary>A new Stable ID <c>e-&lt;16 base32&gt;</c> that no placed Entity uses and <paramref name="inUse"/> refuses.</summary>
    /// <param name="inUse">True for ids already used elsewhere (Level Entities).</param>
    /// <returns>The id.</returns>
    public string NewStableId(Func<string, bool> inUse)
    {
        ArgumentNullException.ThrowIfNull(inUse);
        while (true)
        {
            var id = "e-" + RandomNumberGenerator.GetString(Base32Alphabet, GeneratedIdLength);
            if (!_placed.ContainsKey(id) && !inUse(id))
            {
                return id;
            }
        }
    }

    /// <summary>True when <paramref name="stableId"/> is a valid entry id (<c>ENTRY_ID_PATTERN</c> of <c>@toyart/core</c>).</summary>
    /// <param name="stableId">The id.</param>
    /// <returns>Whether it is valid.</returns>
    public static bool IsValidStableId(string stableId) => StableIdPattern().IsMatch(stableId);

    private void Add(EditOperation op)
    {
        if (!_chunks.TryGetValue(op.Chunk, out var ops))
        {
            ops = [];
            _chunks[op.Chunk] = ops;
        }

        ops.Add(op);
        _all = null;
        NoteSeq(op);
        if (op.StableId.Length == 0)
        {
            return; // Terrain and Kit Piece ops name no Entity.
        }

        _homes.TryAdd(op.StableId, op.Chunk);
        switch (op.Kind)
        {
            case EditOpKind.Place:
                _placed[op.StableId] = op.Chunk;
                break;
            case EditOpKind.Remove:
                _placed.Remove(op.StableId);
                break;
        }
    }

    [GeneratedRegex("^(?!(?:constructor|prototype)$)[a-z0-9][a-z0-9-]{0,39}$", RegexOptions.CultureInvariant)]
    private static partial Regex StableIdPattern();

    /// <summary>Orders Chunks by x, then z.</summary>
    private sealed class ChunkOrder : IComparer<ChunkKey>
    {
        public static ChunkOrder Instance { get; } = new();

        public int Compare(ChunkKey x, ChunkKey y) => x.X != y.X ? x.X.CompareTo(y.X) : x.Z.CompareTo(y.Z);
    }
}
