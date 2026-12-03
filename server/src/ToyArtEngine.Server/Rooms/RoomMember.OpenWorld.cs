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

    /// <summary>The client's known Critical Data revision (0 = none).</summary>
    public uint KnownRevision { get; private set; }

    /// <summary>The client's last applied edit seq (0 = none).</summary>
    public uint KnownEditSeq { get; private set; }

    /// <summary>Merges a repeated want: the higher detail and priority win, the known values are the latest.</summary>
    /// <param name="want">The repeated want.</param>
    public void Merge(ChunkWant want)
    {
        ArgumentNullException.ThrowIfNull(want);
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

    /// <summary>The Snapshot and Chunk reply send budget (ADR 0091).</summary>
    public SendBudget Budget { get; } = new();
}
