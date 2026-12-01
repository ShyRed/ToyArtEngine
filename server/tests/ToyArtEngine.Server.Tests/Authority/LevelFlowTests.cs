using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Realtime;
using Xunit;

namespace ToyArtEngine.Server.Tests.Authority;

/// <summary>
/// M10 contract §11.1 (NET-28, exit criterion 8): a Level change loads off the Room thread, switches,
/// sends <c>LevelChange</c>, waits for every connected member's <c>LevelReady</c> or the timeout, then
/// sends each ready member its spawn in <c>LevelStart</c>; late members start when they report; host
/// and <c>Realtime:LevelChange</c> rules; members joining during a change follow the ready check.
/// </summary>
public sealed class LevelFlowTests
{
    private const string Arena = "level.arena";

    private static AuthorityKit NewKit(Action<ToyArtOptions>? configure = null)
    {
        var kit = new AuthorityKit(AuthorityKit.Level(entities: [AuthorityKit.Entity("crate", 1, 1)]), configure);
        kit.Levels.Levels[Arena] = AuthorityKit.Level(Arena, [AuthorityKit.SpawnPoint(10, 10), AuthorityKit.SpawnPoint(12, 12)], [AuthorityKit.Entity("ball", 11, 11, delegated: true)]);
        return kit;
    }

    private static void Ready(Player player, FakeRoomClient client, uint changeId, string level = Arena) =>
        RoomManager.PostToRoom(player, new LevelReadyCommand(player, client, changeId, level));

    private static async Task<LevelChange> ChangeAsync(AuthorityKit kit, Room room, int requester, FakeRoomClient watcher)
    {
        Assert.Null(room.TryChangeLevel(requester, Arena, LevelChangeReason.Change, null));
        Assert.Equal(LevelFlowPhase.Loading, room.LevelFlow);
        await kit.TickUntilAsync(room, () => watcher.Messages.OfType<LevelChange>().Any());
        return watcher.Messages.OfType<LevelChange>().Single();
    }

    [Fact]
    public async Task AChangeMovesEveryPlayerAfterTheReadyCheck()
    {
        await using var kit = NewKit();
        var (a, clientA, room, joinedA) = kit.Join();
        var (b, clientB, _, _) = kit.Join();
        kit.Place(room, a, clientA, 0, 0);
        Assert.Equal(a.PlayerId, joinedA.HostPlayerId);

        var change = await ChangeAsync(kit, room, a.PlayerId, clientA);
        Assert.Equal((1u, Arena, LevelChangeReason.Change, 30_000), (change.ChangeId, change.Level, change.Reason, change.ReadyTimeoutMs));
        Assert.Single(clientB.Messages.OfType<LevelChange>());
        Assert.Equal(Arena, room.Level);
        Assert.Equal(Arena, room.ToInfo(2).Level);
        Assert.Equal(Arena, room.WorldId);
        Assert.Null(room.EntityByStableId("crate"));
        Assert.NotNull(room.EntityByStableId("ball"));
        Assert.Null(room.Entities[a.NetId].Transform);

        Ready(a, clientA, change.ChangeId);
        kit.Tick(room, 3);
        Assert.Empty(clientA.Messages.OfType<LevelStart>());

        Ready(b, clientB, change.ChangeId);
        await kit.TickUntilAsync(room, () => clientB.Messages.OfType<LevelStart>().Any());
        var startA = clientA.Messages.OfType<LevelStart>().Single();
        var startB = clientB.Messages.OfType<LevelStart>().Single();
        Assert.Equal((change.ChangeId, Arena, Arena), (startA.ChangeId, startA.Level, startA.WorldId));
        Assert.NotNull(startA.Spawn);
        Assert.NotEqual(startA.Spawn!.X, startB.Spawn!.X); // Round robin over the two spawn points.
        kit.Tick(room);
        Assert.Equal(LevelFlowPhase.Idle, room.LevelFlow);
        Assert.Equal(0u, room.LevelChangeId);

        // The first owned update after LevelStart names the new Level and is accepted.
        AuthorityKit.Post(a, clientA, kit.State(a.NetId, 10.1, 10, level: Arena));
        kit.Tick(room);
        Assert.Equal(Arena, room.Entities[a.NetId].Level);
        Assert.Equal(10_100, room.Entities[a.NetId].Transform!.Value.X);
    }

    [Fact]
    public async Task AtTheTimeoutReadyMembersStartAndLateOnesStartWhenTheyReport()
    {
        await using var kit = NewKit();
        var (a, clientA, room, _) = kit.Join();
        var (b, clientB, _, _) = kit.Join();
        var change = await ChangeAsync(kit, room, a.PlayerId, clientA);
        Ready(a, clientA, change.ChangeId);
        Ready(b, clientB, change.ChangeId + 7); // Stale: ignored.
        kit.Tick(room, 2);

        kit.Wait(30_000);
        await kit.TickUntilAsync(room, () => clientA.Messages.OfType<LevelStart>().Any());
        Assert.Empty(clientB.Messages.OfType<LevelStart>());
        Assert.Contains(kit.Kit.Logs.Lines, line => line.Message.StartsWith("TAE8941", StringComparison.Ordinal) && line.Message.Contains(b.PlayerId.ToString(System.Globalization.CultureInfo.InvariantCulture), StringComparison.Ordinal));
        Assert.Equal(LevelFlowPhase.Started, room.LevelFlow);

        Ready(b, clientB, change.ChangeId);
        await kit.TickUntilAsync(room, () => clientB.Messages.OfType<LevelStart>().Any());
        Assert.Equal(change.ChangeId, clientB.Messages.OfType<LevelStart>().Single().ChangeId);
        kit.Tick(room);
        Assert.Equal(LevelFlowPhase.Idle, room.LevelFlow);
    }

    [Fact]
    public async Task AMemberJoiningDuringAChangeFollowsTheReadyCheckAndAResumeGetsTheChangeAgain()
    {
        await using var kit = NewKit();
        var (a, clientA, room, _) = kit.Join();
        var change = await ChangeAsync(kit, room, a.PlayerId, clientA);

        var (c, clientC, _, joinedC) = kit.Join(Arena);
        Assert.Equal(change.ChangeId, joinedC.LevelChangeId);
        Assert.Null(joinedC.Spawn);
        Assert.True(room.Members[c.PlayerId].AwaitingLevelStart);

        RoomManager.OnDisconnected(a, clientA);
        kit.Tick(room);
        var resumed = new FakeRoomClient();
        RoomManager.OnResumed(a, resumed);
        kit.Tick(room);
        Assert.Equal(change.ChangeId, resumed.Messages.OfType<LevelChange>().Single().ChangeId);

        Ready(a, resumed, change.ChangeId);
        Ready(c, clientC, change.ChangeId);
        await kit.TickUntilAsync(room, () => clientC.Messages.OfType<LevelStart>().Any() && resumed.Messages.OfType<LevelStart>().Any());
    }

    [Fact]
    public async Task OnlyTheHostMayChangeLevelByDefaultAndTheHostPassesOnWhenTheCreatorLeaves()
    {
        await using var kit = NewKit();
        var (a, _, room, _) = kit.Join();
        var (b, _, _, joinedB) = kit.Join();
        Assert.Equal(a.PlayerId, joinedB.HostPlayerId);

        var refused = room.TryChangeLevel(b.PlayerId, Arena, LevelChangeReason.Change, null);
        Assert.Equal(("TAE8932", "engine.errors.levelChangeRefused"), (refused!.Code, refused.Key));
        Assert.NotNull(room.TryChangeLevel(a.PlayerId, "Not A Key!", LevelChangeReason.Change, null));
        Assert.NotNull(room.TryChangeLevel(9999, Arena, LevelChangeReason.Change, null));

        kit.Kit.Manager.Leave(a, new LeaveRoom { RequestId = 1 });
        kit.Tick(room);
        Assert.Equal(b.PlayerId, room.HostPlayerId);
        Assert.Null(room.TryChangeLevel(b.PlayerId, Arena, LevelChangeReason.Restart, null));
        Assert.NotNull(room.TryChangeLevel(b.PlayerId, Arena, LevelChangeReason.Restart, null)); // One change at a time.
        Assert.Equal(LevelFlowPhase.Loading, room.LevelFlow);
        Assert.Contains(kit.Kit.Logs.Lines, line => line.Message.StartsWith("TAE8932", StringComparison.Ordinal));
    }

    [Fact]
    public async Task AnyPlayerAndServerOnlyPoliciesAndTheServerChange()
    {
        await using (var kit = NewKit(options => options.Realtime.LevelChange = "AnyPlayer"))
        {
            var (_, _, room, _) = kit.Join();
            var (b, _, _, _) = kit.Join();
            Assert.Null(room.TryChangeLevel(b.PlayerId, Arena, LevelChangeReason.RoundEnd, null));
        }

        await using (var kit = NewKit(options => options.Realtime.LevelChange = "ServerOnly"))
        {
            var (a, clientA, room, _) = kit.Join();
            Assert.NotNull(room.TryChangeLevel(a.PlayerId, Arena, LevelChangeReason.Change, null));

            var change = room.ChangeLevelAsync(Arena, LevelChangeReason.Change);
            await kit.TickUntilAsync(room, () => change.IsCompleted);
            await change;
            Assert.Equal(Arena, room.Level);
            Assert.Single(clientA.Messages.OfType<LevelChange>());
            await Assert.ThrowsAsync<ToyArtException>(() => room.ChangeLevelAsync(Arena, LevelChangeReason.Change)); // The ready check still runs.
        }
    }
}
