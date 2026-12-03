using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.OpenWorld.Internal;

/// <summary>
/// An Open World Room's in-memory state of one Chunk (a Chunk slot, M13 §11.2, SRV-35):
/// <c>Loading → Active ⇄ Idle → evicted</c>. It is Loading until its stored state and its Critical
/// Data both arrived (or one failed); then Active while used and Idle otherwise. Plain data, owned by
/// the Room's tick loop.
/// </summary>
internal sealed class ChunkSlot
{
    /// <summary>Creates a Loading slot.</summary>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="load">The load serial (results of an older load are ignored).</param>
    public ChunkSlot(ChunkKey chunk, long load)
    {
        Chunk = chunk;
        Load = load;
    }

    /// <summary>The Chunk.</summary>
    public ChunkKey Chunk { get; }

    /// <summary>The load serial of this slot.</summary>
    public long Load { get; }

    /// <summary>Loading, Active or Idle.</summary>
    public OpenWorldChunkState State { get; set; } = OpenWorldChunkState.Loading;

    /// <summary>Server Unix ms when the slot became Idle.</summary>
    public long IdleSinceMs { get; set; }

    /// <summary>True while its load waits for the writer to store an eviction of this Room (§11.2).</summary>
    public bool StartPending { get; set; }

    /// <summary>The generation queue the load asked for (a <c>now</c> want of a pending load raises it).</summary>
    public CriticalPriority Priority { get; set; } = CriticalPriority.Ahead;

    /// <summary>True once its Edit Layer and persistent Entities arrived.</summary>
    public bool StoreLoaded { get; set; }

    /// <summary>True once its Critical Data arrived or failed.</summary>
    public bool CriticalDone { get; set; }

    /// <summary>True when the store load or the generation failed; the slot answers <c>unavailable</c> and is dropped.</summary>
    public bool Failed => FailureCode is not null;

    /// <summary>The failure's code (TAE8959, or the generation's M12 code); null without failure.</summary>
    public string? FailureCode { get; set; }

    /// <summary>The failure's message.</summary>
    public string FailureMessage { get; set; } = "";

    /// <summary>True when the generation failed (the reply is <c>CriticalUnavailable</c> first).</summary>
    public bool CriticalFailed { get; set; }

    /// <summary>The Chunk's Critical Data revision (from <c>edit_chunks.revision</c>, 1 unless upgraded).</summary>
    public uint Revision { get; set; } = ChunkStoreData.FirstRevision;

    /// <summary>The Chunk's Critical Data; null until it arrived or when it failed.</summary>
    public CriticalChunkResult? Critical { get; set; }

    /// <summary>The <c>CriticalData</c> message of <see cref="Critical"/> at <see cref="Revision"/>.</summary>
    public CriticalData? Message { get; set; }

    /// <summary>The Critical Data as Rule Handlers query it (layout cells, Gameplay Objects); null until it arrived.</summary>
    public Rooms.RoomCriticalWorld? World { get; set; }

    /// <summary>The first terrain step and its output; null without terrain.</summary>
    public (CriticalStepResult Step, TerrainData Terrain)? Terrain { get; set; }

    /// <summary>The generated heights in mm of <see cref="Terrain"/>; null without terrain.</summary>
    public int[]? GeneratedHeightsMm { get; set; }

    /// <summary>The edited heights, cached for the Edit Layer's last seq <see cref="EditedSeq"/>.</summary>
    public int[]? EditedHeightsMm { get; set; }

    /// <summary>The last seq <see cref="EditedHeightsMm"/> was computed for.</summary>
    public uint EditedSeq { get; set; }

    /// <summary>True when the slot can serve (both parts arrived, nothing failed).</summary>
    public bool Ready => StoreLoaded && CriticalDone && !Failed;
}
