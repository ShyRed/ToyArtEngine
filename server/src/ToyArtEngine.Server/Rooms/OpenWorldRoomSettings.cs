using ToyArtEngine.Server.Configuration;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The validated <c>ToyArt:OpenWorld</c>, <c>MaxPlayersPerWorld</c> and <c>Realtime:Bandwidth</c>
/// options a Room needs (M13 contract §11.3, §15), in the units its tick loop uses.
/// </summary>
internal sealed record OpenWorldRoomSettings
{
    /// <summary>The defaults of <see cref="OpenWorldOptions"/> and <see cref="RealtimeBandwidthOptions"/>.</summary>
    public static OpenWorldRoomSettings Default { get; } = new();

    /// <summary>Seats of an Open World Room (<c>MaxPlayersPerWorld</c>).</summary>
    public int MaxPlayersPerWorld { get; init; } = 64;

    /// <summary>Idle time before a Chunk slot is evicted, in ms (<c>OpenWorld:ChunkEvictAfter</c>).</summary>
    public long ChunkEvictAfterMs { get; init; } = 120_000;

    /// <summary>Chunks around each Player Character kept Active without a subscription.</summary>
    public int ActivationRadius { get; init; } = 1;

    /// <summary>Extra Chunks a client may request beyond the low-detail radius.</summary>
    public int RequestSlack { get; init; } = 1;

    /// <summary>Queued Chunk wants per connection (SEC-17).</summary>
    public int MaxQueuedRequests { get; init; } = 32;

    /// <summary>New Chunk slots per second one member's requests may start (SEC-17).</summary>
    public int ChunkSlotsPerSecond { get; init; } = 32;

    /// <summary>Chunk slots of one Room that requests may fill (SEC-17).</summary>
    public int MaxChunkSlots { get; init; } = 16384;

    /// <summary>Chunk reply bytes per member and second, burst one second (<c>OpenWorld:ChunkBytesPerSecond</c>).</summary>
    public int ChunkBytesPerSecond { get; init; } = 131072;

    /// <summary>Chunk replies per member and Tick.</summary>
    public int MaxChunkRepliesPerTick { get; init; } = 4;

    /// <summary>New ops per Chunk between compactions (stream B).</summary>
    public int CompactEvery { get; init; } = 256;

    /// <summary>Who may edit: <c>Players</c>, <c>Editors</c> or <c>None</c>, canonical case (stream B).</summary>
    public string EditPermission { get; init; } = OpenWorldOptions.PlayersEditPermission;

    /// <summary>Edits per second per Account, 0 = unlimited (stream B).</summary>
    public int EditsPerSecond { get; init; } = 10;

    /// <summary>The largest terrain brush radius in metres (stream B).</summary>
    public double MaxBrushRadius { get; init; } = OpenWorldOptions.MaxBrushRadiusLimit;

    /// <summary>The per-member send budget is on (<c>Realtime:Bandwidth:Enabled</c>).</summary>
    public bool BandwidthEnabled { get; init; } = true;

    /// <summary>The per-member Snapshot send budget in bytes per second, burst one second.</summary>
    public int BandwidthBytesPerSecond { get; init; } = 16384;

    /// <summary>Entities at Chunk distance 3 or more are sent every this many Ticks (<c>Realtime:DistantUpdateInterval</c>).</summary>
    public int DistantUpdateInterval { get; init; } = 4;

    /// <summary>The settings of <paramref name="options"/> (already validated at startup).</summary>
    /// <param name="options">The bound options.</param>
    /// <returns>The settings.</returns>
    public static OpenWorldRoomSettings From(ToyArtOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);
        var openWorld = options.OpenWorld ?? new OpenWorldOptions();
        var bandwidth = options.Realtime.Bandwidth ?? new RealtimeBandwidthOptions();
        return new OpenWorldRoomSettings
        {
            MaxPlayersPerWorld = options.MaxPlayersPerWorld,
            ChunkEvictAfterMs = (long)openWorld.ChunkEvictAfter.TotalMilliseconds,
            ActivationRadius = openWorld.ActivationRadius,
            RequestSlack = openWorld.RequestSlack,
            MaxQueuedRequests = openWorld.MaxQueuedRequests,
            ChunkSlotsPerSecond = openWorld.ChunkSlotsPerSecond,
            MaxChunkSlots = openWorld.MaxChunkSlots,
            ChunkBytesPerSecond = openWorld.ChunkBytesPerSecond,
            MaxChunkRepliesPerTick = openWorld.MaxChunkRepliesPerTick,
            CompactEvery = openWorld.CompactEvery,
            EditPermission = OpenWorldOptionsValidation.ParseEditPermission(openWorld.EditPermission) ?? OpenWorldOptions.PlayersEditPermission,
            EditsPerSecond = openWorld.EditsPerSecond,
            MaxBrushRadius = openWorld.MaxBrushRadius,
            BandwidthEnabled = bandwidth.Enabled,
            BandwidthBytesPerSecond = bandwidth.BytesPerSecond,
            DistantUpdateInterval = options.Realtime.DistantUpdateInterval,
        };
    }
}
