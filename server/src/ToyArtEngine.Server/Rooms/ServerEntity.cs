using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Rooms;

/// <summary>A quantized transform as a value (M09 contract §6): Chunk Key, Chunk-local mm, absolute y mm, packed rotation.</summary>
/// <param name="ChunkX">Chunk Key x.</param>
/// <param name="ChunkZ">Chunk Key z.</param>
/// <param name="X">Chunk-local x in mm.</param>
/// <param name="Y">Absolute y in mm.</param>
/// <param name="Z">Chunk-local z in mm.</param>
/// <param name="Rotation">Smallest-three rotation.</param>
internal readonly record struct TransformState(int ChunkX, int ChunkZ, int X, int Y, int Z, uint Rotation)
{
    /// <summary>The value of a wire transform.</summary>
    public static TransformState From(NetTransform transform)
    {
        ArgumentNullException.ThrowIfNull(transform);
        return new(transform.ChunkX, transform.ChunkZ, transform.X, transform.Y, transform.Z, transform.Rotation);
    }

    /// <summary>A new wire transform with these values.</summary>
    public NetTransform ToNet() => new() { ChunkX = ChunkX, ChunkZ = ChunkZ, X = X, Y = Y, Z = Z, Rotation = Rotation };
}

/// <summary>A velocity in mm/s as a value.</summary>
/// <param name="X">x in mm/s.</param>
/// <param name="Y">y in mm/s.</param>
/// <param name="Z">z in mm/s.</param>
internal readonly record struct VelocityState(int X, int Y, int Z)
{
    /// <summary>The value of a wire velocity.</summary>
    public static VelocityState From(NetVector velocity)
    {
        ArgumentNullException.ThrowIfNull(velocity);
        return new(velocity.X, velocity.Y, velocity.Z);
    }

    /// <summary>A new wire velocity with these values.</summary>
    public NetVector ToNet() => new() { X = X, Y = Y, Z = Z };
}

/// <summary>One stored opaque Component blob (never decoded, SRV-34) and the Tick it last changed.</summary>
/// <param name="Data">The blob bytes as the Owner sent them.</param>
/// <param name="ChangedTick">The server Tick of the last change.</param>
internal sealed record ComponentState(byte[] Data, uint ChangedTick);

/// <summary>
/// One replicated Entity in a Room's Entity store (M09 contract §9.6). Plain data, changed only by its
/// Room's tick loop. The server never simulates it (SRV-27): it stores what the Owner sent and passed
/// the sanity checks.
/// </summary>
internal sealed class ServerEntity
{
    /// <summary>Creates an unplaced Entity.</summary>
    /// <param name="netId">The per-Room Net Id (≥ 1).</param>
    /// <param name="ownerPlayerId">The Owner: a Player id, or 0 for the server.</param>
    /// <param name="spawnTick">The Tick it was created in.</param>
    public ServerEntity(uint netId, int ownerPlayerId, uint spawnTick)
    {
        NetId = netId;
        OwnerPlayerId = ownerPlayerId;
        SpawnTick = spawnTick;
    }

    /// <summary>The per-Room Net Id.</summary>
    public uint NetId { get; }

    /// <summary>The Owner's Player id (0 = the server). Changed only through the Room's ownership methods (M10 §6).</summary>
    public int OwnerPlayerId { get; set; }

    /// <summary>The Stable ID of a networked Level or Edit Layer Entity; "" for Player Characters (M10 §6.1).</summary>
    public string StableId { get; set; } = "";

    /// <summary>True for <c>networked { simulation: "delegated" }</c>: a Player simulates it (§6.3).</summary>
    public bool Delegated { get; set; }

    /// <summary>True when Players may request ownership (§6.2).</summary>
    public bool Transferable { get; set; }

    /// <summary>True when the state is saved with the Game World (§10).</summary>
    public bool Persist { get; set; }

    /// <summary>The Player that holds it by request (0 = not held).</summary>
    public int HeldByPlayerId { get; set; }

    /// <summary>The Tick of the last owner change.</summary>
    public uint OwnerChangedTick { get; set; }

    /// <summary>Server Unix ms of the last owner change (the ownership cooldown); <see cref="long.MinValue"/> when never.</summary>
    public long LastOwnerChangeMs { get; set; } = long.MinValue;

    /// <summary>Server Unix ms of the last owned state the Owner sent (the held idle timeout).</summary>
    public long LastOwnedUpdateMs { get; set; }

    /// <summary>True for a transient networked Entity of <c>IRoomEntities.Spawn</c> (M16 §18.4): never persisted, gone with the Level.</summary>
    public bool Transient { get; set; }

    /// <summary>The Level Spawner that spawned it (its Stable ID), or null (M16 §18.4).</summary>
    public string? SpawnedBy { get; set; }

    /// <summary>True for a Player Character record.</summary>
    public bool IsPlayerCharacter { get; set; }

    /// <summary>The packed Chunk Key of the Entity's Chunk (<c>ChunkKey.Id</c>) for the Chunk index; 0 while unplaced.</summary>
    public long ChunkKeyId { get; set; }

    /// <summary>True for a networked Level or Edit Layer Entity: bound by Stable ID, its Prefab and Level fixed (M10 §6.4).</summary>
    public bool IsLevelBound => StableId.Length > 0;

    /// <summary>
    /// The reason the next delegation of this Entity reports (§6.3): <see cref="OwnershipReason.OwnerLeft"/>
    /// after its Owner left or dropped, else <see cref="OwnershipReason.Delegated"/>.
    /// </summary>
    public OwnershipReason AssignReason { get; set; } = OwnershipReason.Delegated;

    /// <summary>The last accepted state as handed to a new Owner (<c>OwnershipChanged.state</c>).</summary>
    public EntityState State() => new()
    {
        Transform = Transform?.ToNet() ?? new NetTransform(),
        Velocity = Velocity.ToNet(),
        Components = AllBlobs(),
    };

    /// <summary>The Prefab the Owner reported on its first update ("" when none).</summary>
    public string Prefab { get; set; } = "";

    /// <summary>The Level key the Entity is in ("" until reported).</summary>
    public string Level { get; set; } = "";

    /// <summary>The last accepted transform; null while the Entity is unplaced.</summary>
    public TransformState? Transform { get; set; }

    /// <summary>The last accepted velocity.</summary>
    public VelocityState Velocity { get; set; }

    /// <summary>Opaque Component blobs by Component id.</summary>
    public Dictionary<int, ComponentState> Components { get; } = [];

    /// <summary>The Tick the transform last changed.</summary>
    public uint TransformChangedTick { get; set; }

    /// <summary>The Tick the Level last changed.</summary>
    public uint LevelChangedTick { get; set; }

    /// <summary>The Tick the Entity was created in.</summary>
    public uint SpawnTick { get; }

    /// <summary>Server Unix ms of the last accepted update (the speed check's time base).</summary>
    public long LastAcceptedTimeMs { get; set; }

    /// <summary>
    /// The transform the speed check measures from in <see cref="StepTick"/>: the one accepted before
    /// that Tick (or a placement or teleport target in it). Null until the first accepted state.
    /// </summary>
    public TransformState? StepStartTransform { get; set; }

    /// <summary>Server Unix ms of <see cref="StepStartTransform"/>.</summary>
    public long StepStartTimeMs { get; set; }

    /// <summary>The server Tick the step origin belongs to; null before the first accepted state.</summary>
    public uint? StepTick { get; set; }

    /// <summary>Server Unix ms of the last accepted teleport-flagged update; <see cref="long.MinValue"/> when none.</summary>
    public long LastTeleportTimeMs { get; set; } = long.MinValue;

    /// <summary>The blobs as wire values (every Component), ordered by id.</summary>
    public ComponentBlob[] AllBlobs()
    {
        var blobs = new ComponentBlob[Components.Count];
        var index = 0;
        foreach (var (componentId, state) in Components.OrderBy(entry => entry.Key))
        {
            blobs[index++] = new ComponentBlob { ComponentId = componentId, Data = state.Data };
        }

        return blobs;
    }
}
