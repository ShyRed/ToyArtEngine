using System.Diagnostics.CodeAnalysis;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Persistence;
using ToyArtEngine.Server.Tests.Realtime;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Gameplay;

/// <summary>Project content documents by Asset ID (dialogues, World Transformations); counts reads.</summary>
internal sealed class FakeContentDocuments : IContentDocuments
{
    private int _reads;

    /// <summary>Documents by Asset ID.</summary>
    public Dictionary<string, string> Documents { get; } = new(StringComparer.Ordinal);

    /// <summary>How many reads ran.</summary>
    public int Reads => Volatile.Read(ref _reads);

    /// <inheritdoc/>
    public bool TryRead(string assetId, [NotNullWhen(true)] out string? json)
    {
        Interlocked.Increment(ref _reads);
        return Documents.TryGetValue(assetId, out json);
    }
}

/// <summary>A Level catalog of one document Level (<see cref="KitTestKit.Yard"/>) with Prefab collectibles.</summary>
internal sealed class KitLevels : ILevelCatalog
{
    /// <summary>The Level.</summary>
    public LevelInfo Level { get; set; } = new(KitTestKit.Yard, true, default, LevelInfo.DefaultSpawnPointName, [], []);

    /// <summary>Networked Prefab roots by Prefab id (Edit Layer spawns).</summary>
    public Dictionary<string, NetworkedSettings> Prefabs { get; } = new(StringComparer.Ordinal);

    /// <summary>Prefab root collectibles by Prefab id (read through the catalog).</summary>
    public Dictionary<string, CollectibleInfo> PrefabCollectibles { get; } = new(StringComparer.Ordinal);

    /// <inheritdoc/>
    public LevelInfo Get(string levelKey) => levelKey == KitTestKit.Yard ? Level : LevelInfo.Code(levelKey);

    /// <inheritdoc/>
    public NetworkedSettings? PrefabNetworking(string prefab) => Prefabs.GetValueOrDefault(prefab);

    /// <inheritdoc/>
    public CollectibleInfo? PrefabCollectible(string prefab) => PrefabCollectibles.GetValueOrDefault(prefab);
}

/// <summary>
/// A <see cref="RoomTestKit"/> for the Gameplay Kit (M16 §18): one document Level with networked
/// Entities, collectibles and Spawners, a recording persistence writer, fake content documents and
/// the Game's registrations. Rooms tick only when the test calls <see cref="Tick"/>.
/// </summary>
internal sealed class KitTestKit : IAsyncDisposable
{
    /// <summary>The Level key (and Game World id).</summary>
    public const string Yard = "level.yard";

    private readonly ServiceProvider _provider;
    private long _nowMs = 1000;

    /// <summary>Creates the kit.</summary>
    /// <param name="configure">Changes the options.</param>
    /// <param name="register">Adds services (build rules, an editor check).</param>
    /// <param name="worlds">The Game World store (empty by default).</param>
    /// <param name="saves">The Player save store (empty by default).</param>
    public KitTestKit(
        Action<ToyArtOptions>? configure = null, Action<IServiceCollection>? register = null, IWorldStore? worlds = null, IPlayerSaveStore? saves = null)
    {
        var services = new ServiceCollection().AddSingleton<IPersistenceWriter>(Writer).AddSingleton<IContentDocuments>(Content);
        register?.Invoke(services);
        _provider = services.BuildServiceProvider();
        Rooms = new RoomTestKit(configure, new RoomServices(Levels, worlds ?? new EmptyWorldStore(), saves ?? new EmptyPlayerSaveStore(), Registry, _provider));
    }

    /// <summary>The Level catalog.</summary>
    public KitLevels Levels { get; } = new();

    /// <summary>The persistence writer (batches recorded and confirmed).</summary>
    public RecordingWriter Writer { get; } = new() { AutoComplete = true };

    /// <summary>The Project content documents.</summary>
    public FakeContentDocuments Content { get; } = new();

    /// <summary>The Game's registrations.</summary>
    public GameplayRegistry Registry { get; } = new();

    /// <summary>The Room manager kit.</summary>
    public RoomTestKit Rooms { get; }

    /// <summary>The time of the next Tick.</summary>
    public long NowMs => _nowMs;

    /// <summary>A networked Level Entity entry.</summary>
    public static NetworkedEntityInfo Entity(string stableId, double x, double z, string prefab = "prefab.crate", bool persist = false) =>
        new(stableId, prefab, new Vector3d(x, 0, z), QuaternionD.Identity, new NetworkedSettings(false, true, persist));

    /// <summary>Sets the Level's networked Entities and collectible entries (by Stable ID).</summary>
    public void Level(NetworkedEntityInfo[] entities, Dictionary<string, CollectibleInfo>? collectibles = null, SpawnerInfo[]? spawners = null) =>
        Levels.Level = Levels.Level with
        {
            NetworkedEntities = entities,
            Collectibles = collectibles ?? new Dictionary<string, CollectibleInfo>(StringComparer.Ordinal),
            Spawners = spawners ?? [],
        };

    /// <summary>Joins a Player, waits for the Game World and places its Character at (x, 0, z) unless <paramref name="placed"/> is false.</summary>
    public async Task<(Player Player, FakeRoomClient Client, Room Room)> JoinAsync(double x = 0, double z = 0, bool placed = true, string? accountId = null)
    {
        var (player, client) = Rooms.Connect(accountId);
        var (room, joined) = Rooms.QuickJoin(player, client, Yard, Advance());
        var deadline = DateTime.UtcNow.AddSeconds(10);
        while (room.WorldLoading)
        {
            Assert.True(DateTime.UtcNow < deadline, "The Game World did not load.");
            Tick(room);
            await Task.Delay(5, TestContext.Current.CancellationToken);
        }

        if (placed)
        {
            Move(room, player, client, joined.PlayerNetId, x, z);
        }

        return (player, client, room);
    }

    /// <summary>Moves a Player Character to (x, 0, z) with a teleport-flagged owned update (past the teleport cooldown) and ticks.</summary>
    public void Move(Room room, Player player, FakeRoomClient client, uint netId, double x, double z)
    {
        _nowMs += 1100;
        RoomTestKit.Post(player, client, 1, Rooms.State(netId, x, 0, z, teleport: true));
        Tick(room);
    }

    /// <summary>Ticks once, 50 ms after the last Tick.</summary>
    public void Tick(Room room) => room.Tick(Advance());

    /// <summary>Ticks <paramref name="count"/> times.</summary>
    public void Tick(Room room, int count)
    {
        for (var i = 0; i < count; i++)
        {
            Tick(room);
        }
    }

    /// <summary>Posts a built-in action and ticks once so it runs.</summary>
    public void Call<TRequest, TResult>(Room room, Player player, FakeRoomClient client, GameActionDescriptor<TRequest, TResult> action, TRequest request, uint requestId)
    {
        GameplayTestKit.Call(player, client, action, request, requestId);
        Tick(room);
    }

    /// <summary>Ticks until request <paramref name="requestId"/> is answered (async actions), at most 5 s.</summary>
    public async Task<GameActionResult> AnswerAsync(Room room, FakeRoomClient client, uint requestId)
    {
        var deadline = DateTime.UtcNow.AddSeconds(5);
        while (true)
        {
            if (GameplayTestKit.ResultOf(client, requestId) is { } result)
            {
                return result;
            }

            Assert.True(DateTime.UtcNow < deadline, $"Request {requestId} was not answered.");
            Tick(room);
            await Task.Delay(5, TestContext.Current.CancellationToken);
        }
    }

    /// <summary>The decoded result of a successful action.</summary>
    public static TResult Result<TRequest, TResult>(FakeRoomClient client, GameActionDescriptor<TRequest, TResult> action, uint requestId)
    {
        var result = GameplayTestKit.ResultOf(client, requestId) ?? throw new InvalidOperationException($"no result for request {requestId}");
        Assert.True(result.Error is null, $"request {requestId} failed with {result.Error?.Code}");
        return action.Result.Decode(result.Payload);
    }

    /// <summary>The error code of a failed action.</summary>
    public static string ErrorCode(FakeRoomClient client, uint requestId) => GameplayTestKit.ErrorOf(client, requestId).Code;

    /// <summary>The decoded Game events of one engine event descriptor.</summary>
    public static IReadOnlyList<T> Events<T>(FakeRoomClient client, GameEventDescriptor<T> descriptor) =>
        [.. GameplayTestKit.Events(client, descriptor.Tag).Select(message => descriptor.Payload.Decode(message.Payload))];

    /// <summary>The Net Id of the networked Entity with <paramref name="stableId"/>.</summary>
    public static uint NetIdOf(Room room, string stableId) => room.Entities.Values.Single(entity => entity.StableId == stableId).NetId;

    /// <inheritdoc/>
    public async ValueTask DisposeAsync()
    {
        await Rooms.DisposeAsync().ConfigureAwait(false);
        await _provider.DisposeAsync().ConfigureAwait(false);
    }

    private long Advance()
    {
        var now = _nowMs;
        _nowMs += 50;
        return now;
    }
}
