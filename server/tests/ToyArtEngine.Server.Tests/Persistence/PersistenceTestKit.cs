using System.Collections.Concurrent;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Realtime;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Persistence;

/// <summary>Room services for persistence tests: in-memory stores and a writer that records batches until the test completes them.</summary>
internal static class PersistenceTestKit
{
    /// <summary>Room services over <paramref name="writer"/> and the given stores (empty ones by default).</summary>
    public static RoomServices Services(IPersistenceWriter writer, IWorldStore? worlds = null, IPlayerSaveStore? saves = null)
    {
        var provider = new ServiceCollection().AddSingleton(writer).BuildServiceProvider();
        return new RoomServices(new DocumentLevels(), worlds ?? new EmptyWorldStore(), saves ?? new EmptyPlayerSaveStore(), new GameplayRegistry(), provider);
    }

    /// <summary>Ticks the Room (1 Tick per call, 50 ms apart from <paramref name="nowMs"/>) until its Game World is loaded.</summary>
    /// <returns>The time of the last Tick.</returns>
    public static async Task<long> TickUntilLoadedAsync(Room room, long nowMs)
    {
        var deadline = DateTime.UtcNow.AddSeconds(10);
        do
        {
            nowMs += 50;
            room.Tick(nowMs);
            if (!room.WorldLoading)
            {
                return nowMs;
            }

            await Task.Delay(5, TestContext.Current.CancellationToken);
        }
        while (DateTime.UtcNow < deadline);

        throw new TimeoutException("The Game World did not load.");
    }

    /// <summary>A Player joined to a loaded Room and its Player Character placed at (x, 0, z).</summary>
    public static async Task<(Room Room, Rooms.Player Player, FakeRoomClient Client, long NowMs)> JoinPlacedAsync(RoomTestKit kit, double x = 1, double z = 2)
    {
        var (player, client) = kit.Connect();
        var (room, joined) = kit.QuickJoin(player, client);
        var nowMs = await TickUntilLoadedAsync(room, 1000);
        RoomTestKit.Post(player, client, 1, kit.State(joined.PlayerNetId, x, 0, z));
        nowMs += 50;
        room.Tick(nowMs);
        return (room, player, client, nowMs);
    }
}

/// <summary>A Level catalog that reads every key as an empty document Level, so its Rooms have a Game World (M10 invariant 8: code Levels persist nothing).</summary>
internal sealed class DocumentLevels : ILevelCatalog
{
    /// <inheritdoc/>
    public LevelInfo Get(string levelKey) => new(levelKey, true, default, LevelInfo.DefaultSpawnPointName, [], []);
}

/// <summary>Records every batch; the test completes each one (or lets <see cref="AutoComplete"/> do it).</summary>
internal sealed class RecordingWriter : IPersistenceWriter
{
    private readonly ConcurrentQueue<PersistenceBatch> _batches = new();

    /// <summary>False refuses every batch (a full or stopped writer).</summary>
    public bool Accept { get; set; } = true;

    /// <summary>When set, every batch is completed at once with this outcome.</summary>
    public bool? AutoComplete { get; set; }

    /// <summary>Called when a batch is queued (before the Room continues).</summary>
    public Action<PersistenceBatch>? OnEnqueue { get; set; }

    /// <summary>Every accepted batch in order.</summary>
    public IReadOnlyList<PersistenceBatch> Batches => [.. _batches];

    /// <inheritdoc/>
    public bool TryEnqueue(PersistenceBatch batch)
    {
        if (!Accept)
        {
            return false;
        }

        _batches.Enqueue(batch);
        OnEnqueue?.Invoke(batch);
        if (AutoComplete is { } outcome)
        {
            batch.Committed?.Invoke(batch.Id, outcome);
        }

        return true;
    }

    /// <summary>Reports the outcome of <paramref name="batch"/> to its Room.</summary>
    public static void Complete(PersistenceBatch batch, bool succeeded) => batch.Committed?.Invoke(batch.Id, succeeded);
}

/// <summary>A Player save store that answers every load with one save.</summary>
internal sealed class FixedSaveStore(PlayerSave? save) : IPlayerSaveStore
{
    /// <inheritdoc/>
    public Task<PlayerSave?> LoadAsync(string accountId, string worldId, CancellationToken cancellationToken) =>
        Task.FromResult(save is null ? null : save with { AccountId = accountId, WorldId = worldId });
}

/// <summary>A Game World store with fixed content, or one that fails.</summary>
internal sealed class FixedWorldStore(GameWorldData? world, bool fail = false) : IWorldStore
{
    /// <summary>How many loads ran.</summary>
    public int Loads { get; private set; }

    /// <inheritdoc/>
    public Task<GameWorldData> LoadAsync(string worldId, CancellationToken cancellationToken)
    {
        Loads++;
        return fail
            ? Task.FromException<GameWorldData>(new IOException("disk on fire"))
            : Task.FromResult(world is null ? GameWorldData.Empty(worldId) : world with { WorldId = worldId });
    }
}
