using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.Internal;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Chunk replies (M13 contract §3.3, §12.2, §12.3): a <c>full</c> want gets <c>CriticalData</c> (omitted
/// when the client's known revision is current) and its Edit Layer in <c>ChunkEdits</c> (incremental
/// from its known seq, or a reset), and subscribes the member; a <c>low</c> want gets one
/// <c>ChunkSummary</c>; a slot that failed answers <c>CriticalUnavailable</c> (generation failures) and
/// <c>ChunkRefused{unavailable}</c>.
/// </summary>
internal sealed partial class Room
{
    private void ReplyFull(RoomMember member, IRoomClient client, QueuedChunkWant want, ChunkSlot slot)
    {
        if (want.KnownRevision != slot.Revision && slot.Message is { } data)
        {
            client.Send(data);
            ChargeReply(member, "criticalData", WireSize.Of(data));
        }

        var reply = ChunkEditLayers.Resync(slot.Chunk, want.KnownEditSeq);
        foreach (var edits in ChunkEditsMessages(slot.Chunk, reply))
        {
            client.Send(edits);
            ChargeReply(member, "chunkEdits", WireSize.Of(edits));
        }

        member.Subscriptions.Add(slot.Chunk);
        _metrics.RecordOpenWorldRequest("full");
    }

    private void ReplyLow(RoomMember member, IRoomClient client, QueuedChunkWant want, ChunkSlot slot)
    {
        if (Summary(slot) is not { } summary)
        {
            var error = ServerErrors.ChunkLoadFailed(slot.Chunk.ToString(), "the Level Recipe has no terrain step to summarize");
            client.Send(new ChunkRefused { ChunkX = slot.Chunk.X, ChunkZ = slot.Chunk.Z, Detail = ChunkDetail.Low, Reason = ChunkRefusalReason.Unavailable, Code = error.Code });
            return;
        }

        client.Send(summary);
        ChargeReply(member, "chunkSummary", WireSize.Of(summary.Terrain) + 64);
        _metrics.RecordOpenWorldRequest("low");
    }

    private void ReplyUnavailable(IRoomClient client, QueuedChunkWant want, ChunkSlot slot)
    {
        var code = CriticalLimits.WireCode(slot.FailureCode ?? ToyArtErrorCodes.ChunkLoadFailed);
        if (slot.CriticalFailed && want.Detail == ChunkDetail.Full)
        {
            client.Send(new CriticalUnavailable
            {
                WorldId = WorldId,
                Level = Level,
                ChunkX = slot.Chunk.X,
                ChunkZ = slot.Chunk.Z,
                Revision = slot.Revision,
                Code = code,
                Message = Truncate(CriticalLimits.WireMessage(slot.FailureCode ?? "", slot.FailureMessage), 512),
            });
        }

        client.Send(new ChunkRefused { ChunkX = slot.Chunk.X, ChunkZ = slot.Chunk.Z, Detail = want.Detail, Reason = ChunkRefusalReason.Unavailable, Code = code });
        if (want.AlsoLow)
        {
            client.Send(new ChunkRefused { ChunkX = slot.Chunk.X, ChunkZ = slot.Chunk.Z, Detail = ChunkDetail.Low, Reason = ChunkRefusalReason.Unavailable, Code = code });
        }

        _metrics.RecordOpenWorldRequest("unavailable");
    }

    /// <summary>The <c>ChunkSummary</c> of a slot (§12.2): its terrain step at 17 × 17 with the Edit Layer's terrain edits; null without terrain.</summary>
    internal ChunkSummary? Summary(ChunkSlot slot)
    {
        ArgumentNullException.ThrowIfNull(slot);
        if (slot.Terrain is not { } terrain || EditedHeights(slot) is not { } edited)
        {
            return null;
        }

        var payload = CriticalPayload.From(ChunkTerrain.Summary(terrain.Terrain, edited, ChunkEditLayers.TerrainEdits(slot.Chunk)));
        return new ChunkSummary
        {
            WorldId = WorldId,
            Level = Level,
            ChunkX = slot.Chunk.X,
            ChunkZ = slot.Chunk.Z,
            Revision = slot.Revision,
            EditSeq = ChunkEditLayers.LastSeq(slot.Chunk),
            Terrain = new CriticalOutput
            {
                StepId = terrain.Step.StepId,
                Generator = terrain.Step.Generator,
                GeneratorVersion = terrain.Step.GeneratorVersion,
                Seed = terrain.Step.Seed,
                DataTag = payload.DataTag,
                Payload = payload.Bytes.ToArray(),
            },
        };
    }

    /// <summary>The slot's generated heights with its terrain edits, cached per last edit seq; null without terrain.</summary>
    internal int[]? EditedHeights(ChunkSlot slot)
    {
        ArgumentNullException.ThrowIfNull(slot);
        if (slot.Terrain is not { } terrain || slot.GeneratedHeightsMm is not { } generated)
        {
            return null;
        }

        var seq = ChunkEditLayers.LastSeq(slot.Chunk);
        if (slot.EditedHeightsMm is null || slot.EditedSeq != seq)
        {
            slot.EditedHeightsMm = ChunkTerrain.Edited(generated, terrain.Terrain.Samples, ChunkEditLayers.TerrainEdits(slot.Chunk));
            slot.EditedSeq = seq;
        }

        return slot.EditedHeightsMm;
    }

    /// <summary>A reply split into messages of at most 4096 ops: only the first has <c>reset</c>, all carry the same <c>lastSeq</c>; no ops → one message.</summary>
    private IEnumerable<ChunkEdits> ChunkEditsMessages(ChunkKey chunk, ChunkEditsReply reply)
    {
        var index = 0;
        do
        {
            var count = Math.Min(MaxEditOpsPerMessage, reply.Ops.Count - index);
            var ops = new EditOp[count];
            for (var offset = 0; offset < count; offset++)
            {
                ops[offset] = ToWire(reply.Ops[index + offset]);
            }

            yield return new ChunkEdits
            {
                WorldId = WorldId,
                ChunkX = chunk.X,
                ChunkZ = chunk.Z,
                Reset = reply.Reset && index == 0,
                FromSeq = reply.FromSeq,
                LastSeq = reply.LastSeq,
                CompactedThrough = reply.CompactedThrough,
                Ops = ops,
            };
            index += count;
        }
        while (index < reply.Ops.Count);
    }

    /// <summary>The <c>CriticalData</c> of one Open World Chunk at <paramref name="revision"/>.</summary>
    private CriticalData ChunkCriticalData(ChunkKey chunk, uint revision, CriticalChunkResult result) => new()
    {
        WorldId = WorldId,
        Level = Level,
        ChunkX = chunk.X,
        ChunkZ = chunk.Z,
        Revision = revision,
        Recipe = result.Recipe,
        Outputs = [.. result.Outputs.Select(step => new CriticalOutput
        {
            StepId = step.StepId,
            Generator = step.Generator,
            GeneratorVersion = step.GeneratorVersion,
            Seed = step.Seed,
            DataTag = step.Payload.DataTag,
            Payload = step.Payload.Bytes.ToArray(),
        })],
    };
}
