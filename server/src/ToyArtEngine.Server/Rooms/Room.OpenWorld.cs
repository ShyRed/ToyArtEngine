using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Configuration;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The Open World Room (M13 contract §11, ADR 0086): the one shared Room of an Open World Level. It
/// keeps Chunk slots (<c>Room.OpenWorldSlots.cs</c>), serves Chunk requests
/// (<c>Room.OpenWorldRequests.cs</c>, <c>Room.OpenWorldReplies.cs</c>) and implements
/// <see cref="IOpenWorldChunks"/> for stream B's edits. A Room on a plain Level has no slots and
/// behaves exactly as in M12 (invariant 2).
/// </summary>
internal sealed partial class Room : IOpenWorldChunks
{
    private readonly Dictionary<ChunkKey, ChunkSlot> _slots = [];
    private IChunkEditLayers? _chunkLayers;
    private long _nextSlotLoad;

    /// <summary>True when the Room hosts an Open World Level (set by the Room manager when it opens the Room).</summary>
    internal bool HostsOpenWorld { get; init; }

    /// <summary>The Chunk slots (tick thread and tests only).</summary>
    internal IReadOnlyDictionary<ChunkKey, ChunkSlot> ChunkSlots => _slots;

    private volatile int _activeChunkCount;
    private volatile int _idleChunkCount;

    /// <summary>Active slots, published each Tick for <see cref="OpenWorld.IOpenWorlds.List"/> (any thread).</summary>
    internal int ActiveChunkCount
    {
        get => _activeChunkCount;
        private set => _activeChunkCount = value;
    }

    /// <summary>Idle slots, published each Tick for <see cref="OpenWorld.IOpenWorlds.List"/> (any thread).</summary>
    internal int IdleChunkCount
    {
        get => _idleChunkCount;
        private set => _idleChunkCount = value;
    }

    /// <summary>The Level's Open World setting; null outside an Open World Room or before the Level loaded.</summary>
    internal OpenWorldSettings? OpenWorldSetting => HostsOpenWorld ? LevelInfo.OpenWorld : null;

    /// <summary>
    /// The per-Chunk Edit Layers (§11.5): stream B's (through <see cref="ProvideChunkEditLayers"/>),
    /// else one registered in the Room services, else an in-memory one that keeps what Chunks load.
    /// </summary>
    internal IChunkEditLayers ChunkLayers
    {
        get
        {
            if (_chunkLayers is null)
            {
                IChunkEditLayers? layers = null;
                ProvideChunkEditLayers(ref layers);
                _chunkLayers = layers ?? Services.Provider.GetService<IChunkEditLayers>() ?? new MemoryChunkEditLayers();
            }

            return _chunkLayers;
        }
    }

    /// <summary>B (<c>Room.WorldEdits.cs</c>): the Room's own <see cref="IChunkEditLayers"/>; left null to use the default.</summary>
    partial void ProvideChunkEditLayers(ref IChunkEditLayers? layers);

    /// <summary>B: whether the member may edit (<c>OpenWorldInfo.canEdit</c>); <c>Editors</c> needs the Project editor check.</summary>
    partial void CanMemberEdit(RoomMember member, ref bool canEdit);

    partial void IsOpenWorldRoom(ref bool openWorld) => openWorld = HostsOpenWorld;

    partial void DescribeOpenWorld(RoomMember member, ref OpenWorldInfo? info)
    {
        if (OpenWorldSetting is not { } setting)
        {
            return;
        }

        var options = _settings.OpenWorld;
        var canEdit = string.Equals(options.EditPermission, OpenWorldOptions.PlayersEditPermission, StringComparison.Ordinal);
        CanMemberEdit(member, ref canEdit);
        var bounds = setting.Bounds;
        info = new OpenWorldInfo
        {
            HomeChunkX = LevelInfo.Chunk.X,
            HomeChunkZ = LevelInfo.Chunk.Z,
            SimulateRadius = setting.Rings.Simulate,
            RenderRadius = setting.Rings.Render,
            LowDetailRadius = setting.Rings.LowDetail,
            Bounded = bounds is not null,
            MinChunkX = bounds?.MinX ?? 0,
            MinChunkZ = bounds?.MinZ ?? 0,
            MaxChunkX = bounds?.MaxX ?? 0,
            MaxChunkZ = bounds?.MaxZ ?? 0,
            RequestSlack = options.RequestSlack,
            MaxQueuedRequests = options.MaxQueuedRequests,
            EditsPerSecond = options.EditsPerSecond,
            CanEdit = canEdit,
        };
    }

    partial void OnMemberJoinedOpenWorld(RoomMember member, long nowMs) => ForgetChunks(member);

    partial void OnMemberLeavingOpenWorld(RoomMember member, long nowMs) => ForgetChunks(member);

    /// <summary>What went to the dead connection may be lost: the client re-requests its Chunks with its known revisions and seqs (§7.1, §12.3).</summary>
    partial void OnMemberResumedOpenWorld(RoomMember member, long nowMs) => ForgetChunks(member);

    /// <summary>Drops the member's queued wants and subscriptions.</summary>
    private void ForgetChunks(RoomMember member)
    {
        if (!HostsOpenWorld)
        {
            return;
        }

        member.ChunkQueue.Clear();
        member.Subscriptions.Clear();
    }

    /// <summary>The member's server-known centre (§12.1): its Player Character's Chunk; unplaced, the home Chunk.</summary>
    internal ChunkKey CentreOf(RoomMember member) =>
        _entities.TryGetValue(member.NetId, out var character) && character.Transform is { } transform
            ? new ChunkKey(transform.ChunkX, transform.ChunkZ)
            : LevelInfo.Chunk;

    /// <summary>The Chebyshev distance between two Chunks.</summary>
    internal static int Distance(ChunkKey a, ChunkKey b) => (int)Math.Max(Math.Abs((long)a.X - b.X), Math.Abs((long)a.Z - b.Z));

    /// <inheritdoc/>
    bool IOpenWorldChunks.IsActive(ChunkKey chunk) => _slots.TryGetValue(chunk, out var slot) && slot.State == OpenWorld.OpenWorldChunkState.Active;

    /// <inheritdoc/>
    bool IOpenWorldChunks.TryGetGeneratedHeights(ChunkKey chunk, out int samples, out int[] heightsMm, out IReadOnlyList<string> materialNames)
    {
        if (_slots.TryGetValue(chunk, out var slot) && slot.Ready && slot.Terrain is { } terrain && slot.GeneratedHeightsMm is { } heights)
        {
            samples = terrain.Terrain.Samples;
            heightsMm = heights;
            materialNames = terrain.Terrain.MaterialNames;
            return true;
        }

        samples = 0;
        heightsMm = [];
        materialNames = [];
        return false;
    }

    /// <inheritdoc/>
    void IOpenWorldChunks.Broadcast(ChunkKey chunk, IReadOnlyList<EditOperation> ops)
    {
        ArgumentNullException.ThrowIfNull(ops);
        if (ops.Count == 0)
        {
            return;
        }

        var message = new EditOps { WorldId = WorldId, Full = false, Ops = [.. ops.Select(ToWire)] };
        foreach (var member in _members.Values)
        {
            if (member.Subscriptions.Contains(chunk) && member.Client is { } client)
            {
                client.Send(message);
                ChargeReply(member, "editOps", WireSize.Of(new ChunkEdits { Ops = message.Ops }));
            }
        }
    }

    /// <summary>The Game World id an Open World Room runs: its Level key (§11.1), readable from any thread.</summary>
    internal string GameWorldId => Level;

    /// <summary>Level changes are refused in Open World Rooms (§11.1, TAE8958); null in other Rooms.</summary>
    private Gameplay.GameError? OpenWorldLevelChangeRefusal(int requesterPlayerId, string level)
    {
        if (!HostsOpenWorld)
        {
            return null;
        }

        var error = Diagnostics.ServerErrors.OpenWorldLevelChange(Level);
        AuthorityLog.LevelChangeRefused(_logger, error.Code, Id, level, requesterPlayerId, error.What);
        return EngineGameErrors.OpenWorldLevelChange;
    }

    /// <summary>The slots' Room-wide view of Critical Data for Rule Handlers (§11.5), or null outside an Open World Room.</summary>
    internal Generation.Critical.ICriticalWorld? OpenWorldCritical => HostsOpenWorld ? new OpenWorldCriticalWorld(this) : null;
}
