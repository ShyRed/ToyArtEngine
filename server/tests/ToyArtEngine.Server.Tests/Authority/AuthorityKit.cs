using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Realtime;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Tests.Authority;

/// <summary>A Level catalog of fixed infos (unknown keys are code Levels), with Prefab root settings for Edit ops.</summary>
internal sealed class FakeLevels : ILevelCatalog
{
    /// <summary>Levels by key.</summary>
    public Dictionary<string, LevelInfo> Levels { get; } = new(StringComparer.Ordinal);

    /// <summary>Networked Prefab roots by Prefab id.</summary>
    public Dictionary<string, NetworkedSettings> Prefabs { get; } = new(StringComparer.Ordinal);

    /// <inheritdoc/>
    public LevelInfo Get(string levelKey) => Levels.TryGetValue(levelKey, out var info) ? info : LevelInfo.Code(levelKey);

    /// <inheritdoc/>
    public NetworkedSettings? PrefabNetworking(string prefab) => Prefabs.GetValueOrDefault(prefab);
}

/// <summary>A Game World store of fixed Worlds; <see cref="Fail"/> makes every load throw; <see cref="Gate"/> holds loads back.</summary>
internal sealed class FakeWorlds : IWorldStore
{
    /// <summary>Worlds by id.</summary>
    public Dictionary<string, GameWorldData> Worlds { get; } = new(StringComparer.Ordinal);

    /// <summary>Throw on load.</summary>
    public bool Fail { get; set; }

    /// <summary>When set, loads wait for it.</summary>
    public TaskCompletionSource? Gate { get; set; }

    /// <inheritdoc/>
    public async Task<GameWorldData> LoadAsync(string worldId, CancellationToken cancellationToken)
    {
        if (Gate is { } gate)
        {
            await gate.Task.ConfigureAwait(false);
        }

        return Fail ? throw new InvalidOperationException("disk on fire") : Worlds.GetValueOrDefault(worldId) ?? GameWorldData.Empty(worldId);
    }
}

/// <summary>A Player save store of fixed saves by (Account, World); loads can fail or wait per Account.</summary>
internal sealed class FakeSaves : IPlayerSaveStore
{
    /// <summary>Saves by "account|world".</summary>
    public Dictionary<string, PlayerSave> Saves { get; } = new(StringComparer.Ordinal);

    /// <summary>Accounts whose loads throw (a database error).</summary>
    public HashSet<string> Failing { get; } = new(StringComparer.Ordinal);

    /// <summary>Gates by Account: a load of that Account waits for its gate first.</summary>
    public Dictionary<string, Task> Gates { get; } = new(StringComparer.Ordinal);

    /// <inheritdoc/>
    public async Task<PlayerSave?> LoadAsync(string accountId, string worldId, CancellationToken cancellationToken)
    {
        if (Gates.GetValueOrDefault(accountId) is { } gate)
        {
            await gate.ConfigureAwait(false);
        }

        return Failing.Contains(accountId) ? throw new InvalidOperationException("database is locked") : Saves.GetValueOrDefault(accountId + "|" + worldId);
    }
}

/// <summary>
/// A <see cref="RoomTestKit"/> over a document Level <see cref="Yard"/> (one Chunk at the origin by
/// default) with fake Level, World and save stores, plus helpers for Players, owned states and Ticks.
/// </summary>
internal sealed class AuthorityKit : IAsyncDisposable
{
    /// <summary>The document Level the tests use.</summary>
    public const string Yard = "level.yard";

    private long _nowMs = 1000;

    /// <summary>Creates the kit.</summary>
    /// <param name="level">The Level info of <see cref="Yard"/>; null for an empty document Level.</param>
    /// <param name="configure">Changes the options.</param>
    /// <param name="gameplay">The Game registrations.</param>
    /// <param name="provider">The service provider Rule Handlers come from.</param>
    public AuthorityKit(LevelInfo? level = null, Action<ToyArtOptions>? configure = null, GameplayRegistry? gameplay = null, IServiceProvider? provider = null)
    {
        Levels.Levels[Yard] = level ?? Level();
        var services = RoomServices.Empty with { Levels = Levels, Worlds = Worlds, Saves = Saves };
        if (gameplay is not null)
        {
            services = services with { Gameplay = gameplay };
        }

        if (provider is not null)
        {
            services = services with { Provider = provider };
        }

        Kit = new RoomTestKit(configure, services);
    }

    /// <summary>The underlying kit.</summary>
    public RoomTestKit Kit { get; }

    /// <summary>The Level catalog.</summary>
    public FakeLevels Levels { get; } = new();

    /// <summary>The Game World store.</summary>
    public FakeWorlds Worlds { get; } = new();

    /// <summary>The Player save store.</summary>
    public FakeSaves Saves { get; } = new();

    /// <summary>The time of the next <see cref="Tick"/>.</summary>
    public long NowMs => _nowMs;

    /// <summary>A document Level with these spawn points and networked Entities.</summary>
    public static LevelInfo Level(string key = Yard, SpawnPointInfo[]? spawnPoints = null, NetworkedEntityInfo[]? entities = null, string spawnPointName = "default") =>
        new(key, true, default, spawnPointName, spawnPoints ?? [], entities ?? []);

    /// <summary>A networked Entity entry.</summary>
    public static NetworkedEntityInfo Entity(string stableId, double x, double z, bool delegated = false, bool transferable = true, bool persist = false, string prefab = "prefab.crate") =>
        new(stableId, prefab, new Vector3d(x, 0, z), QuaternionD.Identity, new NetworkedSettings(delegated, transferable, persist));

    /// <summary>A spawn point.</summary>
    public static SpawnPointInfo SpawnPoint(double x, double z, string name = "default") => new(name, new Vector3d(x, 0, z), QuaternionD.Identity);

    /// <summary>Connects a Player and quick joins <paramref name="level"/> (one Tick).</summary>
    public (Player Player, FakeRoomClient Client, Room Room, RoomJoined Joined) Join(string level = Yard, string? accountId = null)
    {
        var (player, client) = Kit.Connect(accountId);
        var (room, joined) = Kit.QuickJoin(player, client, level, Advance());
        return (player, client, room, joined);
    }

    /// <summary>Ticks <paramref name="room"/> once, 50 ms after the last Tick.</summary>
    public void Tick(Room room) => room.Tick(Advance());

    /// <summary>Ticks <paramref name="room"/> <paramref name="count"/> times.</summary>
    public void Tick(Room room, int count)
    {
        for (var i = 0; i < count; i++)
        {
            Tick(room);
        }
    }

    /// <summary>Lets <paramref name="ms"/> pass without a Tick.</summary>
    public void Wait(long ms) => _nowMs += ms;

    /// <summary>Ticks until <paramref name="done"/> holds (off-thread loads post back), at most 5 s of wall time.</summary>
    public async Task TickUntilAsync(Room room, Func<bool> done)
    {
        var deadline = DateTime.UtcNow.AddSeconds(5);
        while (true)
        {
            Tick(room);
            if (done())
            {
                return;
            }

            if (DateTime.UtcNow > deadline)
            {
                throw new TimeoutException("The Room did not reach the expected state.");
            }

            await Task.Delay(5).ConfigureAwait(false);
        }
    }

    /// <summary>An owned state of <paramref name="netId"/> at metres (x, y, z) in <paramref name="level"/>.</summary>
    public OwnedEntityState State(uint netId, double x, double z, double y = 0, string level = Yard, bool teleport = false)
    {
        var state = Kit.State(netId, x, y, z, teleport);
        state.Level = level;
        return state;
    }

    /// <summary>Posts an owned update.</summary>
    public static void Post(Player player, FakeRoomClient client, params OwnedEntityState[] states) => RoomTestKit.Post(player, client, 1, states);

    /// <summary>Places the Player Character of <paramref name="player"/> at (x, z) with a first owned update and ticks.</summary>
    public void Place(Room room, Player player, FakeRoomClient client, double x, double z, string level = Yard)
    {
        Post(player, client, State(player.NetId, x, z, level: level));
        Tick(room);
    }

    /// <summary>The Net Id of the networked Entity with <paramref name="stableId"/>.</summary>
    public static uint NetIdOf(Room room, string stableId) => room.Entities.Values.Single(entity => entity.StableId == stableId).NetId;

    /// <summary>Posts an ownership request or release.</summary>
    public static void Ownership(Player player, FakeRoomClient client, uint requestId, uint netId, bool release = false) =>
        RoomManager.PostToRoom(player, new OwnershipCommand(player, client, requestId, netId, release));

    /// <inheritdoc/>
    public ValueTask DisposeAsync() => Kit.DisposeAsync();

    private long Advance()
    {
        var now = _nowMs;
        _nowMs += 50;
        return now;
    }
}
