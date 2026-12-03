using System.Globalization;
using System.Text;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// A canonical text dump of one Open World Chunk on the server (M13 §11.2, §19.1, invariant 6): its
/// revision, the hashes of its Critical Data payloads, its Edit Layer and its persistent Entities
/// (Stable ID, Prefab, transform, Component blobs). Net Ids are left out: a reactivated Chunk gets new
/// ones. Two dumps are equal when their lines are.
/// </summary>
/// <param name="Chunk">The Chunk.</param>
/// <param name="Lines">One line per fact, in a fixed order.</param>
internal sealed record OpenWorldChunkDump(ChunkKey Chunk, IReadOnlyList<string> Lines)
{
    /// <inheritdoc/>
    public bool Equals(OpenWorldChunkDump? other) => other is not null && Chunk == other.Chunk && Lines.SequenceEqual(other.Lines, StringComparer.Ordinal);

    /// <inheritdoc/>
    public override int GetHashCode() => HashCode.Combine(Chunk, Lines.Count);

    /// <inheritdoc/>
    public override string ToString() => $"Chunk {Chunk}:\n" + string.Join('\n', Lines);
}

/// <summary>Dumps of Chunk slots (tests and diagnostics).</summary>
internal sealed partial class Room
{
    /// <summary>The dump of a loaded Chunk slot, or null when the Chunk has no ready slot (tick thread and tests only).</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <returns>The dump, or null.</returns>
    internal OpenWorldChunkDump? DumpChunk(ChunkKey chunk)
    {
        if (!_slots.TryGetValue(chunk, out var slot) || !slot.Ready)
        {
            return null;
        }

        var lines = new List<string> { Format($"revision {slot.Revision}") };
        foreach (var step in slot.Critical?.Outputs ?? [])
        {
            lines.Add(Format($"critical {step.StepId} {step.Generator}@{step.GeneratorVersion} seed {step.Seed} {step.Payload.Hash}"));
        }

        var layer = ChunkEditLayers.Resync(chunk, 0);
        lines.Add(Format($"edits last {layer.LastSeq} compacted {layer.CompactedThrough}"));
        foreach (var op in layer.Ops)
        {
            lines.Add(Format($"op {op.Seq} {op.Kind} {op.StableId} {op.Prefab} {op.Position} {op.Rotation}") + Blobs(op.Components));
        }

        var names = _names.EntriesFrom(0);
        foreach (var entity in _entities.Values.Where(entity => entity.Persist && entity.StableId.Length > 0 && InChunk(entity, chunk)).OrderBy(entity => entity.StableId, StringComparer.Ordinal))
        {
            var transform = entity.Transform!.Value;
            var blobs = new SortedDictionary<string, byte[]>(StringComparer.Ordinal);
            foreach (var (componentId, state) in entity.Components)
            {
                if (componentId >= 1 && componentId <= names.Length)
                {
                    blobs[names[componentId - 1].Name] = state.Data;
                }
            }

            lines.Add(Format($"entity {entity.StableId} {entity.Prefab} {transform}") + Blobs(blobs));
        }

        return new OpenWorldChunkDump(chunk, lines);
    }

    private static string Format(FormattableString text) => text.ToString(CultureInfo.InvariantCulture);

    private static string Blobs(IReadOnlyDictionary<string, byte[]> blobs)
    {
        var text = new StringBuilder();
        foreach (var (name, data) in blobs.OrderBy(entry => entry.Key, StringComparer.Ordinal))
        {
            text.Append(' ').Append(name).Append('=').Append(Convert.ToHexStringLower(data));
        }

        return text.ToString();
    }
}
