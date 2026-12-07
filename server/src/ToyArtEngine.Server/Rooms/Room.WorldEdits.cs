using System.Buffers.Binary;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal.WorldEdits;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Terrain and Kit Piece edits of the Room's Game World (M13 contract §13, ADR 0089): the brush and
/// Kit Piece ops, the per-Account edit quota, and the Chunks they may touch. In an Open World Room
/// (<see cref="OpenWorldChunks"/> set by the Chunk slots) every touched Chunk must be Active with
/// Critical Data and new ops go to its subscribers; in a Room on a Level the Level's Chunk with its
/// Critical Data is the only editable Chunk and ops go to every member (M10). Room thread only.
/// </summary>
internal sealed partial class Room
{
    private readonly Dictionary<ChunkKey, CachedTerrainSum> _terrainSums = [];
    private EditQuota? _editQuota;

    private IOpenWorldChunks? _openWorldChunks;

    /// <summary>
    /// The Chunk slots of an Open World Room (M13 §11.5): the Room itself when it hosts an Open World
    /// Level; null in a Room on a Level, which edits its Level's Chunk only. Tests may set a fake.
    /// </summary>
    internal IOpenWorldChunks? OpenWorldChunks
    {
        get => _openWorldChunks ?? (HostsOpenWorld ? this : null);
        set => _openWorldChunks = value;
    }

    private EditQuota EditQuota => _editQuota ??= new EditQuota(_settings.WorldEdits.EditsPerSecond);

    /// <summary>
    /// The per-Account edit quota (§13.2): takes one token of <paramref name="accountId"/>'s bucket.
    /// Rule Handlers' edits do not count.
    /// </summary>
    /// <param name="accountId">The editing Account.</param>
    /// <returns>False when the bucket is empty (TAE8952).</returns>
    internal bool TryTakeEditQuota(string accountId) => EditQuota.TryTake(accountId, CurrentTimeMs);

    /// <summary>The Room's logger (category <c>ToyArtEngine.Rooms</c>), for the built-in edit actions.</summary>
    internal Microsoft.Extensions.Logging.ILogger Logger => _logger;

    /// <summary>Counts one edit action in <c>toyart.openworld.edits</c> (M13 §18).</summary>
    /// <param name="kind">The op kind (<c>terrain</c> or <c>kitPiece</c>).</param>
    /// <param name="outcome"><c>ok</c> or the refusal's error code.</param>
    internal void RecordWorldEdit(string kind, string outcome) => _metrics.RecordOpenWorldEdit(kind, outcome);

    /// <summary>The edit settings (<c>ToyArt:OpenWorld</c>).</summary>
    internal WorldEditSettings WorldEditSettings => _settings.WorldEdits;

    /// <summary>Runs a brush and appends one <c>terrain</c> op per touched Chunk (§13.3); nothing is written on failure.</summary>
    /// <param name="stroke">The brush.</param>
    /// <param name="byPlayer">True for a Player's <c>EditTerrain</c>: in a Room on a Level it keeps the Rule Handlers' reserve free.</param>
    /// <returns>The new ops (empty when nothing changed).</returns>
    /// <exception cref="ToyArtException">TAE8953, TAE8954 or TAE8940.</exception>
    internal IReadOnlyList<EditOperation> TerrainEdit(BrushStroke stroke, bool byPlayer = false)
    {
        RequireWorldLoaded();
        var deltas = TerrainBrushMath.Run(stroke, _settings.WorldEdits.MaxBrushRadiusMm, BrushChunkOf, HostsOpenWorld ? IsInOpenWorld : null);
        foreach (var (chunk, _) in deltas)
        {
            EditLayerData.RequireRoom(chunk, 1 + PlayerReserve(byPlayer));
        }

        var ops = new List<EditOperation>(deltas.Count);
        foreach (var (chunk, delta) in deltas)
        {
            var op = EditLayerData.AppendWorldEdit(chunk, delta, null);
            ops.Add(op);
            BroadcastWorldEdit(op);
        }

        return ops;
    }

    /// <summary>Sets or clears one Kit Piece cell (§13.4).</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="edit">The cell edit.</param>
    /// <param name="byPlayer">True for a Player's <c>EditKitPiece</c>: in a Room on a Level it keeps the Rule Handlers' reserve free.</param>
    /// <param name="components">Reserved entries stored with the op (a Player's charge record), or null.</param>
    /// <returns>The new op; null when an empty cell was cleared.</returns>
    /// <exception cref="ToyArtException">TAE8953, TAE8954 or TAE8940.</exception>
    internal EditOperation? KitPieceEdit(ChunkKey chunk, KitPieceEdit edit, bool byPlayer = false, IReadOnlyDictionary<string, byte[]>? components = null)
    {
        ArgumentNullException.ThrowIfNull(edit);
        RequireWorldLoaded();
        KitPieceRules.Validate(edit);
        if (!IsEditableChunk(chunk, byPlayer))
        {
            throw ServerErrors.ChunkNotLoaded(chunk.ToString());
        }

        if (edit.Remove && KitPieceOpAt(chunk, edit) is null)
        {
            return null;
        }

        EditLayerData.RequireRoom(chunk, 1 + PlayerReserve(byPlayer));

        var op = EditLayerData.AppendWorldEdit(chunk, null, edit, edit.Remove ? null : components);
        BroadcastWorldEdit(op);
        return op;
    }

    /// <summary>The summed terrain edits of a Chunk, cached until its layer changes; null without terrain ops.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <returns>The sum.</returns>
    internal TerrainEditSum? TerrainEditsOf(ChunkKey chunk)
    {
        var ops = EditLayerData.OpsOf(chunk);
        var last = ops.Count > 0 ? ops[^1].Seq : 0;
        if (_terrainSums.TryGetValue(chunk, out var cached) && cached.Count == ops.Count && cached.LastSeq == last)
        {
            return cached.Sum;
        }

        var sum = TerrainEditSums.Sum(ops);
        _terrainSums[chunk] = new CachedTerrainSum(ops.Count, last, sum);
        return sum;
    }

    /// <summary>
    /// The generated heights of an editable Chunk (§11.5): from the Chunk slot in an Open World Room,
    /// else from the first terrain output of the Level's Critical Data.
    /// </summary>
    internal bool TryGetGeneratedHeights(ChunkKey chunk, out int samples, out int[] heightsMm, out IReadOnlyList<string> materialNames)
    {
        if (OpenWorldChunks is { } openWorld)
        {
            if (openWorld.IsActive(chunk) && openWorld.TryGetGeneratedHeights(chunk, out samples, out heightsMm, out materialNames))
            {
                return true;
            }
        }
        else if (chunk == LevelInfo.Chunk && _criticalResult is { } result && FirstTerrain(result) is { } terrain)
        {
            samples = terrain.Samples;
            heightsMm = HeightsMm(terrain);
            materialNames = terrain.MaterialNames;
            return true;
        }

        (samples, heightsMm, materialNames) = (0, [], []);
        return false;
    }

    /// <summary>B: Critical Data of an upgraded Chunk reaches its slot (stream A pushes <c>CriticalData</c> with the new revision to its subscribers).</summary>
    /// <param name="command">The upgrade's result.</param>
    partial void ReplaceChunkCritical(ChunkUpgradedCommand command);

    partial void ApplyChunkUpgraded(ChunkUpgradedCommand command, long nowMs)
    {
        _terrainSums.Remove(command.Chunk); // The deltas stay; they now add to the new heights.
        ReplaceChunkCritical(command);
    }

    partial void TickWorldEdits(long nowMs)
    {
        CompactWhenDue(nowMs);
        if (ServerTick % 256 == 0)
        {
            EditQuota.Trim(nowMs);
        }
    }

    /// <summary>
    /// A Chunk whose Kit Pieces may change (§13.2): Active in an Open World Room; in a Room on a Level
    /// the Level's Chunk, for a Player only once its Critical Data arrived (Rule Handlers may edit a
    /// Level without a Level Recipe, as in M10).
    /// </summary>
    private bool IsEditableChunk(ChunkKey chunk, bool byPlayer) =>
        OpenWorldChunks is { } openWorld ? openWorld.IsActive(chunk) : chunk == LevelInfo.Chunk && (!byPlayer || _criticalResult is not null);

    /// <summary>
    /// The ops a Player's edit must leave free in a Room on a Level, which never compacts (M13
    /// invariant 2): a quarter of <c>Persistence:MaxEditOpsPerChunk</c>, so Players can never fill the
    /// Chunk and lock out the Rule Handlers' ops (TAE8940). 0 for Rule Handlers and Open World Rooms.
    /// </summary>
    private int PlayerReserve(bool byPlayer) => byPlayer && OpenWorldChunks is null ? _settings.MaxEditOpsPerChunk / 4 : 0;

    /// <summary>The op that set the Kit Piece now in <paramref name="edit"/>'s cell; null when the cell is empty.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="edit">An edit of the cell (its piece and rotation do not matter).</param>
    /// <returns>The op.</returns>
    internal EditOperation? KitPieceOpAt(ChunkKey chunk, KitPieceEdit edit)
    {
        var cell = KitCellKey.Of(edit);
        var ops = EditLayerData.OpsOf(chunk);
        for (var index = ops.Count - 1; index >= 0; index--)
        {
            if (ops[index].KitPiece is { } existing && KitCellKey.Of(existing) == cell)
            {
                return existing.Remove ? null : ops[index];
            }
        }

        return null;
    }

    private BrushChunk? BrushChunkOf(ChunkKey chunk) =>
        TryGetGeneratedHeights(chunk, out var samples, out var heights, out var names) ? new BrushChunk(samples, heights, TerrainEditsOf(chunk), names) : null;

    /// <summary>
    /// Sends a new op and keeps the Chunk's cached terrain sum current: a Kit Piece op leaves it as it
    /// is, a terrain op adds to it, so a stroke does not sum the whole layer again.
    /// </summary>
    private void BroadcastWorldEdit(EditOperation op)
    {
        var ops = EditLayerData.OpsOf(op.Chunk);
        var before = ops.Count >= 2 ? ops[^2].Seq : 0;
        if (_terrainSums.TryGetValue(op.Chunk, out var cached) && ops.Count > 0 && ReferenceEquals(ops[^1], op) && cached.Count == ops.Count - 1 && cached.LastSeq == before)
        {
            _terrainSums[op.Chunk] = new CachedTerrainSum(ops.Count, op.Seq, TerrainEditSums.Append(cached.Sum, op));
        }
        else
        {
            _terrainSums.Remove(op.Chunk);
        }

        BroadcastEditOp(op);
    }

    private static TerrainData? FirstTerrain(Generation.Critical.CriticalChunkResult result)
    {
        foreach (var step in result.Outputs)
        {
            if (step.Payload.Data is TerrainData terrain && terrain.Samples >= 2 && terrain.Heights.Length >= terrain.Samples * terrain.Samples * 2)
            {
                return terrain;
            }
        }

        return null;
    }

    /// <summary>Heights in mm: <c>baseMm + h · stepMm</c>, h a little-endian uint16 per sample (PROC-21).</summary>
    private static int[] HeightsMm(TerrainData terrain)
    {
        var heights = new int[terrain.Samples * terrain.Samples];
        for (var index = 0; index < heights.Length; index++)
        {
            var steps = BinaryPrimitives.ReadUInt16LittleEndian(terrain.Heights.AsSpan(index * 2, 2));
            heights[index] = (int)(terrain.BaseMm + ((long)steps * terrain.StepMm));
        }

        return heights;
    }

    /// <summary>A Chunk's terrain sum and the layer state it was computed from.</summary>
    private sealed record CachedTerrainSum(int Count, uint LastSeq, TerrainEditSum? Sum);
}
