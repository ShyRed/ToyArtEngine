using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Gameplay.Internal.WorldEdits;

/// <summary>
/// Folds one Chunk's Edit Layer (M13 contract §13.5, ADR 0089, PROC-31): a place and its later
/// remove vanish (with the modifies between them), modifies merge into their place (or into the
/// previous modify of a Level Entity, which a later remove supersedes), terrain deltas sum per sample
/// with the last paint per sample, and the last Kit Piece op per cell wins (a final remove leaves the
/// cell empty, so it vanishes too). Surviving ops keep their sequence numbers. Replaying the folded
/// layer gives the same Entities, terrain and Kit Pieces as the unfolded one. Pure.
/// </summary>
internal static class EditLayerCompaction
{
    /// <summary>Folds <paramref name="ops"/>.</summary>
    /// <param name="ops">One Chunk's ops in seq order.</param>
    /// <returns>The folded ops in seq order.</returns>
    public static IReadOnlyList<EditOperation> Fold(IReadOnlyList<EditOperation> ops)
    {
        ArgumentNullException.ThrowIfNull(ops);
        var kept = new List<EditOperation>();
        var byStableId = new Dictionary<string, List<EditOperation>>(StringComparer.Ordinal);
        var cells = new Dictionary<KitCellKey, EditOperation>();
        var terrain = new List<EditOperation>();
        foreach (var op in ops)
        {
            switch (op.Kind)
            {
                case EditOpKind.Terrain:
                    terrain.Add(op);
                    break;
                case EditOpKind.KitPiece when op.KitPiece is { } cell:
                    cells[KitCellKey.Of(cell)] = op;
                    break;
                case EditOpKind.Place or EditOpKind.Remove or EditOpKind.Modify:
                    if (!byStableId.TryGetValue(op.StableId, out var entity))
                    {
                        entity = [];
                        byStableId[op.StableId] = entity;
                    }

                    FoldEntityOp(entity, op);
                    break;
                default:
                    kept.Add(op); // A Kit Piece op without its cell: kept as it is.
                    break;
            }
        }

        kept.AddRange(byStableId.Values.SelectMany(entity => entity));
        kept.AddRange(cells.Values.Where(op => !op.KitPiece!.Remove));
        kept.AddRange(FoldTerrain(terrain));
        kept.Sort((left, right) => left.Seq.CompareTo(right.Seq));
        return kept;
    }

    private static void FoldEntityOp(List<EditOperation> entity, EditOperation op)
    {
        switch (op.Kind)
        {
            case EditOpKind.Place:
                entity.Add(op);
                break;
            case EditOpKind.Modify when entity.Count > 0 && entity[^1].Kind is EditOpKind.Place or EditOpKind.Modify:
                entity[^1] = entity[^1] with { Components = Merge(entity[^1].Components, op.Components) };
                break;
            case EditOpKind.Modify:
                entity.Add(op);
                break;
            case EditOpKind.Remove:
                while (entity.Count > 0 && entity[^1].Kind == EditOpKind.Modify)
                {
                    entity.RemoveAt(entity.Count - 1); // The Entity is gone: its changes do not matter.
                }

                if (entity.Count > 0 && entity[^1].Kind == EditOpKind.Place)
                {
                    entity.RemoveAt(entity.Count - 1); // A place and its remove vanish.
                }
                else
                {
                    entity.Add(op); // Removes a Level Entity (or one placed before the layer was folded).
                }

                break;
        }
    }

    private static Dictionary<string, byte[]> Merge(IReadOnlyDictionary<string, byte[]> first, IReadOnlyDictionary<string, byte[]> later)
    {
        var merged = new Dictionary<string, byte[]>(first, StringComparer.Ordinal);
        foreach (var (name, bytes) in later)
        {
            merged[name] = bytes;
        }

        return merged;
    }

    /// <summary>
    /// The terrain ops as one height op plus one paint op per material, numbered with the latest
    /// terrain seqs (there are never more folded ops than terrain ops: each op paints one material).
    /// </summary>
    private static IEnumerable<EditOperation> FoldTerrain(List<EditOperation> terrain)
    {
        if (terrain.Count == 0 || TerrainEditSums.Sum(terrain) is not { } sum)
        {
            return [];
        }

        var heights = Enumerable.Range(0, sum.HeightDeltasMm.Length).Where(index => sum.HeightDeltasMm[index] != 0).ToArray();
        if (heights.Length == 0 && sum.Paint.Count == 0)
        {
            return []; // Every delta cancelled out.
        }

        var materials = sum.Paint.GroupBy(entry => entry.Value, StringComparer.Ordinal)
            .OrderBy(group => group.Key, StringComparer.Ordinal)
            .Select(group => (Material: group.Key, Indices: group.Select(entry => entry.Key).Order().ToArray()))
            .ToList();
        var deltas = new List<TerrainEditDelta>();
        if (heights.Length > 0 || materials.Count == 0)
        {
            var (material, indices) = materials.Count > 0 ? materials[0] : ("", Array.Empty<int>());
            deltas.Add(Delta(sum.Samples, heights, [.. heights.Select(index => sum.HeightDeltasMm[index])], indices, material));
            if (materials.Count > 0)
            {
                materials.RemoveAt(0);
            }
        }

        deltas.AddRange(materials.Select(entry => Delta(sum.Samples, [], [], entry.Indices, entry.Material)));
        var seqs = terrain.Select(op => op.Seq).OrderDescending().Take(deltas.Count).Order().ToList();
        var template = terrain[^1];
        return deltas.Select((delta, index) => template with { Seq = seqs[index], Terrain = delta });
    }

    private static TerrainEditDelta Delta(int samples, int[] heightIndices, int[] heightDeltas, int[] materialIndices, string material) => new()
    {
        Samples = samples,
        HeightIndices = heightIndices,
        HeightDeltasMm = heightDeltas,
        MaterialIndices = materialIndices,
        Material = material,
    };
}
