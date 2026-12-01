using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Persistence;
using ToyArtEngine.Server.Tests.Realtime;
using Xunit;

namespace ToyArtEngine.Server.Tests.Authority;

/// <summary>
/// M10 contract §11.1 with persistence (review fixes): a restart of the running Game World keeps its
/// in-memory Edit Layers and the live inventories; a member that drops after <c>LevelReady</c> gets
/// its <c>LevelStart</c> when it resumes; <c>IRoomHooks.OnLevelStartedAsync</c> runs once per Level.
/// </summary>
public sealed class LevelChangeWorldTests
{
    private const string Arena = "level.arena";

    private static AuthorityKit NewKit(IServiceProvider? provider = null)
    {
        provider ??= new ServiceCollection().AddSingleton<IPersistenceWriter>(new RecordingWriter { AutoComplete = true }).BuildServiceProvider();
        var kit = new AuthorityKit(AuthorityKit.Level(spawnPoints: [AuthorityKit.SpawnPoint(0, 0)]), provider: provider);
        kit.Levels.Levels[Arena] = AuthorityKit.Level(Arena, [AuthorityKit.SpawnPoint(10, 10)]);
        return kit;
    }

    private static void Ready(Player player, FakeRoomClient client, uint changeId, string level) =>
        RoomManager.PostToRoom(player, new LevelReadyCommand(player, client, changeId, level));

    [Fact]
    public async Task ARestartKeepsTheOpsAndInventoryMadeSinceTheLastFlush()
    {
        await using var kit = NewKit();
        var (a, clientA, room, _) = kit.Join();
        kit.Place(room, a, clientA, 1, 1);
        var placed = room.EditLayers.Place("prefab.crate", new Vector3d(2, 0, 2)); // Never flushed: the store has nothing.
        room.GameplayOf(a.PlayerId)!.Inventory.Add("marble", 2);

        Assert.Null(room.TryChangeLevel(a.PlayerId, AuthorityKit.Yard, LevelChangeReason.Restart, null));
        await kit.TickUntilAsync(room, () => clientA.Messages.OfType<LevelChange>().Any());
        Ready(a, clientA, clientA.Messages.OfType<LevelChange>().Single().ChangeId, AuthorityKit.Yard);
        await kit.TickUntilAsync(room, () => clientA.Messages.OfType<LevelStart>().Any());

        var op = Assert.Single(room.EditLayers.All);
        Assert.Equal((placed, 1u), (op.StableId, op.Seq));
        var next = room.EditLayers.Place("prefab.crate", new Vector3d(3, 0, 3));
        Assert.Equal(2u, room.EditLayers.All.Single(edit => edit.StableId == next).Seq); // Not a seq the final batch wrote already.
        Assert.Equal(2, room.GameplayOf(a.PlayerId)!.Inventory.Count("marble"));
    }

    [Fact]
    public async Task AMemberThatDropsAfterLevelReadyGetsItsLevelStartWhenItResumes()
    {
        await using var kit = NewKit();
        var (a, clientA, room, _) = kit.Join();
        var (b, clientB, _, _) = kit.Join();
        Assert.Null(room.TryChangeLevel(a.PlayerId, Arena, LevelChangeReason.Change, null));
        await kit.TickUntilAsync(room, () => clientA.Messages.OfType<LevelChange>().Any());
        var changeId = clientA.Messages.OfType<LevelChange>().Single().ChangeId;

        Ready(a, clientA, changeId, Arena);
        Ready(b, clientB, changeId, Arena);
        Assert.True(a.TryDetach(clientA, kit.NowMs));
        RoomManager.OnDisconnected(a, clientA);
        await kit.TickUntilAsync(room, () => clientB.Messages.OfType<LevelStart>().Any());
        Assert.Empty(clientA.Messages.OfType<LevelStart>());
        Assert.True(room.Members[a.PlayerId].AwaitingLevelStart);

        var back = new FakeRoomClient();
        Assert.True(a.TryAttach(back, out _));
        RoomManager.OnResumed(a, back);
        kit.Tick(room, 2);

        Assert.Equal(changeId, back.Messages.OfType<LevelStart>().Single().ChangeId);
        Assert.Contains(back.Messages.OfType<EditOps>(), message => message.Full && message.WorldId == Arena);
        Assert.Equal(LevelFlowPhase.Idle, room.LevelFlow);
    }

    [Fact]
    public async Task TheLevelStartedHookRunsOncePerLevel()
    {
        var hooks = new CountingHooks();
        var provider = new ServiceCollection()
            .AddSingleton<IPersistenceWriter>(new RecordingWriter { AutoComplete = true })
            .AddSingleton<IRoomHooks>(hooks)
            .BuildServiceProvider();
        await using var kit = NewKit(provider);
        var (a, clientA, room, _) = kit.Join();
        Assert.Equal(1, hooks.LevelStarts);

        Assert.Null(room.TryChangeLevel(a.PlayerId, Arena, LevelChangeReason.Change, null));
        await kit.TickUntilAsync(room, () => clientA.Messages.OfType<LevelChange>().Any());
        kit.Join(Arena); // Joins while the change waits: no hook before the first LevelStart.
        Assert.Equal(1, hooks.LevelStarts);

        var changeId = clientA.Messages.OfType<LevelChange>().Single().ChangeId;
        foreach (var member in room.Members.Values.ToList())
        {
            Ready(member.Player, (FakeRoomClient)member.Client!, changeId, Arena);
        }

        await kit.TickUntilAsync(room, () => room.LevelFlow == LevelFlowPhase.Idle);
        Assert.Equal(2, hooks.LevelStarts);

        kit.Join(Arena); // The Level runs already: no second run for it.
        kit.Tick(room);
        Assert.Equal(2, hooks.LevelStarts);
    }

    /// <summary>Counts <see cref="IRoomHooks.OnLevelStartedAsync"/>.</summary>
    private sealed class CountingHooks : IRoomHooks
    {
        public int LevelStarts { get; private set; }

        public ValueTask OnLevelStartedAsync(IGameRoom room)
        {
            LevelStarts++;
            return ValueTask.CompletedTask;
        }
    }
}
