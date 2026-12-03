using System.Diagnostics.Metrics;

namespace ToyArtEngine.Server.Diagnostics;

/// <summary>
/// The M13 instruments (contract §15, §18): Open World Chunk slots, loads, evictions, requests,
/// edits and compactions, and the per-member send budget. Created on first use from the engine meter.
/// </summary>
public sealed partial class ToyArtMetrics
{
    /// <summary><c>toyart.openworld.chunks</c>: Chunk slots by state (tag <c>state</c>: <c>loading</c>, <c>active</c>, <c>idle</c>; up-down counter).</summary>
    internal const string OpenWorldChunks = "toyart.openworld.chunks";

    /// <summary><c>toyart.openworld.chunk_loads</c>: Chunk slot loads (tag <c>result</c>: <c>ok</c> or <c>failed</c>).</summary>
    internal const string OpenWorldChunkLoads = "toyart.openworld.chunk_loads";

    /// <summary><c>toyart.openworld.evictions</c>: Chunk slots evicted.</summary>
    internal const string OpenWorldEvictions = "toyart.openworld.evictions";

    /// <summary><c>toyart.openworld.requests</c>: Chunk wants (tag <c>outcome</c>: <c>queued</c>, <c>merged</c>, <c>full</c>, <c>low</c>, or a refusal reason).</summary>
    internal const string OpenWorldRequests = "toyart.openworld.requests";

    /// <summary><c>toyart.openworld.edits</c>: Game World edits (tags <c>kind</c>, <c>outcome</c>).</summary>
    internal const string OpenWorldEdits = "toyart.openworld.edits";

    /// <summary><c>toyart.openworld.compactions</c>: Edit Layer compactions (tag <c>result</c>).</summary>
    internal const string OpenWorldCompactions = "toyart.openworld.compactions";

    /// <summary><c>toyart.realtime.bandwidth.deferred</c>: Snapshot updates deferred by the send budget.</summary>
    internal const string BandwidthDeferred = "toyart.realtime.bandwidth.deferred";

    /// <summary><c>toyart.realtime.bytes_sent</c>: estimated bytes sent by the Rooms (tag <c>kind</c>: <c>snapshot</c>, <c>criticalData</c>, <c>chunkEdits</c>, <c>chunkSummary</c>, <c>editOps</c>).</summary>
    internal const string RealtimeBytesSent = "toyart.realtime.bytes_sent";

    private OpenWorldInstruments? _openWorld;

    private OpenWorldInstruments OpenWorldMeters =>
        LazyInitializer.EnsureInitialized(ref _openWorld, () => new OpenWorldInstruments(_roomTickLate.Meter));

    /// <summary>Records a Chunk slot entering (+1) or leaving (−1) a state.</summary>
    /// <param name="state">The state (<c>loading</c>, <c>active</c>, <c>idle</c>).</param>
    /// <param name="delta">+1 or −1.</param>
    internal void RecordOpenWorldChunks(string state, int delta) =>
        OpenWorldMeters.Chunks.Add(delta, new KeyValuePair<string, object?>("state", state));

    /// <summary>Records one Chunk slot load.</summary>
    /// <param name="ok">False when it failed (TAE8959).</param>
    internal void RecordOpenWorldChunkLoad(bool ok) =>
        OpenWorldMeters.ChunkLoads.Add(1, new KeyValuePair<string, object?>("result", ok ? "ok" : "failed"));

    /// <summary>Records one eviction.</summary>
    internal void RecordOpenWorldEviction() => OpenWorldMeters.Evictions.Add(1);

    /// <summary>Records one Chunk want's outcome.</summary>
    /// <param name="outcome">The outcome.</param>
    internal void RecordOpenWorldRequest(string outcome) =>
        OpenWorldMeters.Requests.Add(1, new KeyValuePair<string, object?>("outcome", outcome));

    /// <summary>Records one edit (stream B).</summary>
    /// <param name="kind">The op kind.</param>
    /// <param name="outcome">The outcome (<c>ok</c> or an error code).</param>
    internal void RecordOpenWorldEdit(string kind, string outcome) =>
        OpenWorldMeters.Edits.Add(1, new KeyValuePair<string, object?>("kind", kind), new KeyValuePair<string, object?>("outcome", outcome));

    /// <summary>Records one compaction (stream B).</summary>
    /// <param name="ok">False when it failed (TAE8957).</param>
    internal void RecordOpenWorldCompaction(bool ok) =>
        OpenWorldMeters.Compactions.Add(1, new KeyValuePair<string, object?>("result", ok ? "ok" : "failed"));

    /// <summary>Records updates deferred by a send budget.</summary>
    /// <param name="count">How many.</param>
    internal void RecordBandwidthDeferred(int count) => OpenWorldMeters.Deferred.Add(count);

    /// <summary>Records bytes a Room sent (estimated before encoding).</summary>
    /// <param name="kind">The message kind.</param>
    /// <param name="bytes">The bytes.</param>
    internal void RecordBytesSent(string kind, long bytes) =>
        OpenWorldMeters.BytesSent.Add(bytes, new KeyValuePair<string, object?>("kind", kind));

    /// <summary>The M13 instruments of one meter.</summary>
    /// <param name="meter">The engine meter.</param>
    private sealed class OpenWorldInstruments(Meter meter)
    {
        public UpDownCounter<long> Chunks { get; } = meter.CreateUpDownCounter<long>(OpenWorldChunks, "{chunk}", "Open World Chunk slots by state.");

        public Counter<long> ChunkLoads { get; } = meter.CreateCounter<long>(OpenWorldChunkLoads, "{load}", "Open World Chunk slot loads.");

        public Counter<long> Evictions { get; } = meter.CreateCounter<long>(OpenWorldEvictions, "{chunk}", "Open World Chunk slots evicted.");

        public Counter<long> Requests { get; } = meter.CreateCounter<long>(OpenWorldRequests, "{want}", "Open World Chunk wants by outcome.");

        public Counter<long> Edits { get; } = meter.CreateCounter<long>(OpenWorldEdits, "{edit}", "Open World edits by kind and outcome.");

        public Counter<long> Compactions { get; } = meter.CreateCounter<long>(OpenWorldCompactions, "{compaction}", "Edit Layer compactions.");

        public Counter<long> Deferred { get; } = meter.CreateCounter<long>(BandwidthDeferred, "{update}", "Snapshot updates deferred by the send budget.");

        public Counter<long> BytesSent { get; } = meter.CreateCounter<long>(RealtimeBytesSent, "By", "Bytes the Rooms sent, by message kind.");
    }
}
