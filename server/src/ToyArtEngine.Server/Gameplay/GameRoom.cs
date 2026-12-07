using System.Diagnostics.CodeAnalysis;
using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Gameplay;

/// <summary>
/// A Room as Rule Handlers see it (M10 contract §8.2). Every member is used on the Room thread
/// only (ADR 0073); touching it elsewhere throws in Development (TAE8923).
/// </summary>
public interface IGameRoom
{
    /// <summary>The Room id.</summary>
    string Id { get; }

    /// <summary>The Level key the Room runs.</summary>
    string Level { get; }

    /// <summary>The Game World id ("" when persistence is off).</summary>
    string WorldId { get; }

    /// <summary>The current server Tick.</summary>
    uint ServerTick { get; }

    /// <summary>The server's Unix ms of the current Tick.</summary>
    long ServerTimeMs { get; }

    /// <summary>The members, connected or in their grace window.</summary>
    IReadOnlyList<IRoomPlayer> Players { get; }

    /// <summary>The replicated Entities.</summary>
    IRoomEntities Entities { get; }

    /// <summary>The Game World's Edit Layers.</summary>
    IEditLayers Edits { get; }

    /// <summary>The registered data tables.</summary>
    IGameTables Tables { get; }

    /// <summary>The Game World's Flags (M16 §18.4): persisted with it, or for the Room's life without persistence.</summary>
    IWorldFlags Flags => throw new NotSupportedException("This IGameRoom has no Flags.");

    /// <summary>The World Transformation Events of the Room (M16 §15, §18.4).</summary>
    IWorldTransformations Transformations => throw new NotSupportedException("This IGameRoom has no World Transformations.");

    /// <summary>Sends a Game event to <paramref name="to"/>, or to every member when null.</summary>
    /// <typeparam name="T">The payload type.</typeparam>
    /// <param name="gameEvent">The event descriptor.</param>
    /// <param name="payload">The payload.</param>
    /// <param name="to">One Player, or null for every member.</param>
    [SuppressMessage("Naming", "CA1716:Identifiers should not match keywords", Justification = "The M10 contract API name.")]
    void SendEvent<T>(GameEventDescriptor<T> gameEvent, T payload, IRoomPlayer? to = null);

    /// <summary>Starts a Level change (§11.1); completes when the new Level is loaded on the server.</summary>
    /// <param name="level">The new Level key.</param>
    /// <param name="reason">Why the Level changes.</param>
    /// <returns>The change.</returns>
    Task ChangeLevelAsync(string level, LevelChangeReason reason = LevelChangeReason.Change);
}

/// <summary>A member of a Room as Rule Handlers see it.</summary>
public interface IRoomPlayer
{
    /// <summary>The per-process Player id.</summary>
    int PlayerId { get; }

    /// <summary>The Account id.</summary>
    string AccountId { get; }

    /// <summary>The display name.</summary>
    string DisplayName { get; }

    /// <summary>False while the Player is in its grace window.</summary>
    bool Connected { get; }

    /// <summary>The client's reported RTT in ms (0 = unknown).</summary>
    int RttMs { get; }

    /// <summary>The Net Id of the Player Character.</summary>
    uint CharacterNetId { get; }

    /// <summary>The Player Character's position in metres; null while unplaced.</summary>
    Vector3d? CharacterPosition { get; }

    /// <summary>The Player's inventory (GPK-08).</summary>
    IInventory Inventory { get; }

    /// <summary>Game data saved with the Player save.</summary>
    IPlayerData Data { get; }

    /// <summary>
    /// True for a guest seat: a Local Player 2–4 seated on another Player's connection (M20 §11.3,
    /// ADR 0102). It has no Player Save: its inventory and <see cref="Data"/> last for the session.
    /// </summary>
    bool IsGuestSeat { get; }

    /// <summary>The primary Player whose connection carries this guest seat; null for a primary Player.</summary>
    IRoomPlayer? Primary { get; }

    /// <summary>
    /// The Player's Flags (M16 §18.4): stored in <see cref="Data"/> under <c>flag.&lt;name&gt;</c> and
    /// saved with the Player Save. A guest seat shares its primary Player's Flags: clients keep one
    /// player scope per connection.
    /// </summary>
    IWorldFlags Flags => throw new NotSupportedException("This IRoomPlayer has no Flags.");
}

/// <summary>A position in metres.</summary>
/// <param name="X">x.</param>
/// <param name="Y">y.</param>
/// <param name="Z">z.</param>
public readonly record struct Vector3d(double X, double Y, double Z)
{
    /// <summary>The Euclidean distance to <paramref name="other"/>.</summary>
    /// <param name="other">The other position.</param>
    /// <returns>The distance in metres.</returns>
    public double DistanceTo(Vector3d other)
    {
        var dx = X - other.X;
        var dy = Y - other.Y;
        var dz = Z - other.Z;
        return Math.Sqrt((dx * dx) + (dy * dy) + (dz * dz));
    }
}

/// <summary>A rotation quaternion.</summary>
/// <param name="X">x.</param>
/// <param name="Y">y.</param>
/// <param name="Z">z.</param>
/// <param name="W">w.</param>
public readonly record struct QuaternionD(double X, double Y, double Z, double W)
{
    /// <summary>No rotation.</summary>
    public static QuaternionD Identity { get; } = new(0, 0, 0, 1);
}

/// <summary>One replicated Entity as Rule Handlers see it.</summary>
/// <param name="NetId">The per-Room Net Id.</param>
/// <param name="StableId">The Stable ID ("" for Player Characters and unbound Entities).</param>
/// <param name="Prefab">The Prefab ("" when none).</param>
/// <param name="OwnerPlayerId">The Owner (0 = the server, dormant).</param>
/// <param name="Placed">False until the Entity has a transform.</param>
/// <param name="Position">The position in metres.</param>
/// <param name="Rotation">The rotation.</param>
public readonly record struct RoomEntityInfo(uint NetId, string StableId, string Prefab, int OwnerPlayerId, bool Placed, Vector3d Position, QuaternionD Rotation);

/// <summary>The replicated Entities of a Room.</summary>
public interface IRoomEntities
{
    /// <summary>The Entity with <paramref name="netId"/>.</summary>
    /// <param name="netId">The Net Id.</param>
    /// <param name="entity">The Entity.</param>
    /// <returns>False when unknown.</returns>
    bool TryGet(uint netId, out RoomEntityInfo entity);

    /// <summary>The Entity with <paramref name="stableId"/>.</summary>
    /// <param name="stableId">The Stable ID.</param>
    /// <param name="entity">The Entity.</param>
    /// <returns>False when unknown.</returns>
    bool TryGetByStableId(string stableId, out RoomEntityInfo entity);

    /// <summary>Placed Entities within <paramref name="radiusMeters"/> of <paramref name="position"/>, nearest first.</summary>
    /// <param name="position">The centre.</param>
    /// <param name="radiusMeters">The radius.</param>
    /// <returns>The Entities.</returns>
    IReadOnlyList<RoomEntityInfo> Near(Vector3d position, double radiusMeters);

    /// <summary>Reads a server-visible Component from the Entity's stored blob.</summary>
    /// <typeparam name="T">The Component's data type.</typeparam>
    /// <param name="netId">The Net Id.</param>
    /// <param name="component">The descriptor.</param>
    /// <param name="value">The value.</param>
    /// <returns>False when the Entity or the blob is missing, or the blob does not fit.</returns>
    bool TryReadComponent<T>(uint netId, ServerComponentDescriptor<T> component, [MaybeNullWhen(false)] out T value);

    /// <summary>Moves ownership as a Rule Handler decides (bypasses the request checks).</summary>
    /// <param name="netId">The Net Id.</param>
    /// <param name="ownerPlayerId">The new Owner (0 = the server).</param>
    void SetOwner(uint netId, int ownerPlayerId);

    /// <summary>
    /// Spawns a transient networked Entity of <paramref name="prefab"/> (M16 §18.4): members see it in
    /// their next Snapshot; it is never persisted and goes with a Level change.
    /// </summary>
    /// <param name="prefab">The Prefab's Asset ID.</param>
    /// <param name="position">The position in metres.</param>
    /// <param name="rotation">The rotation (identity when null).</param>
    /// <param name="options">Delegation, transferability and the Stable ID prefix (defaults when null).</param>
    /// <returns>The new Net Id.</returns>
    uint Spawn(string prefab, Vector3d position, QuaternionD? rotation = null, SpawnOptions? options = null) =>
        throw new NotSupportedException("This IRoomEntities cannot spawn.");

    /// <summary>Despawns a networked Entity until the Room starts again (Level Entities return on the next Room start); members see a despawn.</summary>
    /// <param name="netId">The Net Id.</param>
    /// <returns>False when unknown or a Player Character.</returns>
    bool Despawn(uint netId) => throw new NotSupportedException("This IRoomEntities cannot despawn.");
}

/// <summary>Game data saved with a Player save, by key.</summary>
public interface IPlayerData
{
    /// <summary>The value stored under <paramref name="key"/>.</summary>
    /// <typeparam name="T">The value type.</typeparam>
    /// <param name="key">The key.</param>
    /// <param name="codec">The codec it was stored with.</param>
    /// <param name="value">The value.</param>
    /// <returns>False when absent or not decodable.</returns>
    bool TryGet<T>(string key, PayloadCodec<T> codec, [MaybeNullWhen(false)] out T value);

    /// <summary>Stores <paramref name="value"/> under <paramref name="key"/> (saved with the Player save).</summary>
    /// <typeparam name="T">The value type.</typeparam>
    /// <param name="key">The key.</param>
    /// <param name="codec">The codec.</param>
    /// <param name="value">The value.</param>
    [SuppressMessage("Naming", "CA1716:Identifiers should not match keywords", Justification = "The M10 contract API name.")]
    void Set<T>(string key, PayloadCodec<T> codec, T value);

    /// <summary>Removes <paramref name="key"/>.</summary>
    /// <param name="key">The key.</param>
    /// <returns>False when absent.</returns>
    bool Remove(string key);
}

/// <summary>The registered data tables (loaded at startup).</summary>
public interface IGameTables
{
    /// <summary>The rows of <paramref name="table"/> by key; TAE8925 at startup if missing.</summary>
    /// <typeparam name="TRow">The row type.</typeparam>
    /// <param name="table">The descriptor.</param>
    /// <returns>The rows.</returns>
    [SuppressMessage("Naming", "CA1716:Identifiers should not match keywords", Justification = "The M10 contract API name.")]
    IReadOnlyDictionary<string, TRow> Get<TRow>(DataTableDescriptor<TRow> table);
}

/// <summary>An optional Rule Handler for one Entity message tag (NET-26).</summary>
/// <typeparam name="T">The payload type.</typeparam>
public interface IEntityMessageHandler<T>
{
    /// <summary>Decides what happens to one message, on the Room thread.</summary>
    /// <param name="context">The Room, the sender and the target.</param>
    /// <param name="message">The decoded payload.</param>
    /// <returns>Deliver to the Owner, drop, or consumed by the handler.</returns>
    EntityMessageVerdict Handle(EntityMessageContext context, T message);
}

/// <summary>What happens to an Entity message.</summary>
public enum EntityMessageVerdict
{
    /// <summary>Route it to the Entity's Owner.</summary>
    Deliver,

    /// <summary>Drop it (TAE8931, debug).</summary>
    Drop,

    /// <summary>The handler acted on it; nothing is delivered.</summary>
    Consumed,
}

/// <summary>What an Entity message handler knows about one message.</summary>
public sealed class EntityMessageContext
{
    /// <summary>Creates a context (the engine does this for each message).</summary>
    /// <param name="room">The Room.</param>
    /// <param name="sender">The sending Player.</param>
    /// <param name="target">The target Entity.</param>
    public EntityMessageContext(IGameRoom room, IRoomPlayer sender, RoomEntityInfo target)
    {
        ArgumentNullException.ThrowIfNull(room);
        ArgumentNullException.ThrowIfNull(sender);
        Room = room;
        Sender = sender;
        Target = target;
    }

    /// <summary>The Room.</summary>
    public IGameRoom Room { get; }

    /// <summary>The sending Player.</summary>
    public IRoomPlayer Sender { get; }

    /// <summary>The target Entity.</summary>
    public RoomEntityInfo Target { get; }
}

/// <summary>Optional Room lifecycle hooks of a Game (any number, resolved from DI).</summary>
public interface IRoomHooks
{
    /// <summary>A Player joined (after its spawn and inventory were set up).</summary>
    /// <param name="room">The Room.</param>
    /// <param name="player">The Player.</param>
    /// <returns>The hook.</returns>
    ValueTask OnPlayerJoinedAsync(IGameRoom room, IRoomPlayer player) => ValueTask.CompletedTask;

    /// <summary>A Player left the Room.</summary>
    /// <param name="room">The Room.</param>
    /// <param name="player">The Player.</param>
    /// <returns>The hook.</returns>
    ValueTask OnPlayerLeftAsync(IGameRoom room, IRoomPlayer player) => ValueTask.CompletedTask;

    /// <summary>Play started on a Level (Room open or after a Level change).</summary>
    /// <param name="room">The Room.</param>
    /// <returns>The hook.</returns>
    ValueTask OnLevelStartedAsync(IGameRoom room) => ValueTask.CompletedTask;
}
