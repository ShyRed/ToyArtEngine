namespace ToyArtEngine.Server;

/// <summary>
/// <c>ToyArt:OpenWorld</c>: hosting of Open World Rooms (M13 contract §11.3): Chunk slot eviction
/// and activation, Chunk request limits, edit permission, quota, brush size and compaction.
/// Invalid values fail at startup with TAE8961.
/// </summary>
public sealed class OpenWorldOptions
{
    /// <summary>Idle time before a Chunk slot is evicted (at least 1 s). Default 120 s.</summary>
    public TimeSpan ChunkEvictAfter { get; set; } = TimeSpan.FromSeconds(120);

    /// <summary>Chunks around each Player Character kept Active without a subscription (0..4). Default 1.</summary>
    public int ActivationRadius { get; set; } = 1;

    /// <summary>Extra Chunks a client may request beyond the low-detail radius (0..4). Default 1.</summary>
    public int RequestSlack { get; set; } = 1;

    /// <summary>Queued Chunk wants per connection (1..1024, SEC-17). Default 32.</summary>
    public int MaxQueuedRequests { get; set; } = 32;

    /// <summary>
    /// New Chunk slots one connection's requests may start per second (1..1024, SEC-17); the burst
    /// covers the whole request window, <c>(2·(lowDetail + RequestSlack) + 1)²</c>. Wants beyond it wait
    /// in the queue. Default 32.
    /// </summary>
    public int ChunkSlotsPerSecond { get; set; } = 32;

    /// <summary>
    /// Chunk slots one Open World Room holds at most for requests (64..1048576, SEC-17); beyond it
    /// requested Chunks wait until Idle slots are evicted. The Chunks around Player Characters always
    /// load. Default 16384.
    /// </summary>
    public int MaxChunkSlots { get; set; } = 16384;

    /// <summary>
    /// Chunk reply bytes per member and second (16384..16777216, M13 §15): Chunk replies have their own
    /// token bucket with a one-second burst, apart from the Snapshot budget of
    /// <c>Realtime:Bandwidth:BytesPerSecond</c>, so terrain streaming keeps up at flight speed. Off with
    /// <c>Realtime:Bandwidth:Enabled = false</c>. Default 131072 (128 KiB/s).
    /// </summary>
    public int ChunkBytesPerSecond { get; set; } = 131072;

    /// <summary>Chunk replies per member and Tick (1..64). Default 4.</summary>
    public int MaxChunkRepliesPerTick { get; set; } = 4;

    /// <summary>New ops per Chunk between compactions (at least 16, PROC-31). Default 256.</summary>
    public int CompactEvery { get; set; } = 256;

    /// <summary>Who may edit: <c>Players</c> (default), <c>Editors</c> or <c>None</c>, case-insensitive (SEC-18).</summary>
    public string EditPermission { get; set; } = PlayersEditPermission;

    /// <summary>Edits per second per Account, burst equal to the rate (0..1000, 0 = unlimited, SEC-18). Default 10.</summary>
    public int EditsPerSecond { get; set; } = 10;

    /// <summary>The largest terrain brush radius in metres (0.25..32); larger fails with TAE8954. Default 32.</summary>
    public double MaxBrushRadius { get; set; } = MaxBrushRadiusLimit;

    /// <summary>The <see cref="EditPermission"/> value that lets every member edit.</summary>
    public const string PlayersEditPermission = "Players";

    /// <summary>The <see cref="EditPermission"/> value that lets Project editors edit.</summary>
    public const string EditorsEditPermission = "Editors";

    /// <summary>The <see cref="EditPermission"/> value that lets nobody edit (Rule Handlers still may).</summary>
    public const string NoneEditPermission = "None";

    /// <summary>The largest <see cref="MaxBrushRadius"/>: <c>EditTerrain.radiusMm</c> allows 32 m.</summary>
    public const double MaxBrushRadiusLimit = 32;
}
