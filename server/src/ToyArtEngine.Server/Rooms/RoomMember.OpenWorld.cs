using ToyArtEngine.Protocol;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>One queued Chunk want of a member (M13 §12.1); repeated wants merge into it.</summary>
internal sealed class QueuedChunkWant
{
    /// <summary>Creates a want.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="want">The wire want.</param>
    public QueuedChunkWant(ChunkKey chunk, ChunkWant want)
    {
        Chunk = chunk;
        Detail = want.Detail;
        Priority = want.Priority;
        KnownRevision = want.KnownRevision;
        KnownEditSeq = want.KnownEditSeq;
    }

    /// <summary>The Chunk.</summary>
    public ChunkKey Chunk { get; }

    /// <summary>What is asked for (<c>full</c> wins over <c>low</c> when merged).</summary>
    public ChunkDetail Detail { get; private set; }

    /// <summary>How urgent (<c>now</c> wins over <c>ahead</c> when merged).</summary>
    public ChunkPriority Priority { get; private set; }

    /// <summary>
    /// A <c>low</c> and a <c>full</c> want were merged: the client waits for both a Chunk Summary and the
    /// full reply, so both are sent (and both refused).
    /// </summary>
    public bool AlsoLow { get; private set; }

    /// <summary>The client's known Critical Data revision (0 = none).</summary>
    public uint KnownRevision { get; private set; }

    /// <summary>The client's last applied edit seq (0 = none).</summary>
    public uint KnownEditSeq { get; private set; }

    /// <summary>Merges a repeated want: the higher detail and priority win (a merged <c>low</c> is kept in <see cref="AlsoLow"/>), the known values are the latest.</summary>
    /// <param name="want">The repeated want.</param>
    public void Merge(ChunkWant want)
    {
        ArgumentNullException.ThrowIfNull(want);
        AlsoLow |= Detail != want.Detail;
        Detail = Detail == ChunkDetail.Full || want.Detail == ChunkDetail.Full ? ChunkDetail.Full : ChunkDetail.Low;
        Priority = Priority == ChunkPriority.Now || want.Priority == ChunkPriority.Now ? ChunkPriority.Now : ChunkPriority.Ahead;
        KnownRevision = want.KnownRevision;
        KnownEditSeq = want.KnownEditSeq;
    }
}

/// <summary>The per-member state of Open World Rooms (M13 §12) and of the send budget (§15).</summary>
internal sealed partial class RoomMember
{
    /// <summary>Queued Chunk wants by Chunk (at most <c>OpenWorld:MaxQueuedRequests</c>).</summary>
    public Dictionary<ChunkKey, QueuedChunkWant> ChunkQueue { get; } = [];

    /// <summary>Chunks whose later ops and revisions this member receives (answered <c>full</c> wants).</summary>
    public HashSet<ChunkKey> Subscriptions { get; } = [];

    /// <summary>Tokens for new Chunk slots this member's requests may start (SEC-17); -1 until first used.</summary>
    public double SlotTokens { get; set; } = -1;

    /// <summary>When <see cref="SlotTokens"/> was last refilled, in Room ms.</summary>
    public long SlotTokensAtMs { get; set; }

    /// <summary>The Snapshot send budget (ADR 0091).</summary>
    public SendBudget Budget { get; } = new();

    /// <summary>The Chunk reply send budget, apart from Snapshots (M13 §15, ADR 0091).</summary>
    public ReplyBudget ReplyBudget { get; } = new();
}
