using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Authority;
using ToyArtEngine.Server.Tests.Realtime;
using Xunit;

namespace ToyArtEngine.Server.Tests.Persistence;

/// <summary>
/// M10 contract §10.3, §10.5 (review fixes): a Player save always carries the live state. A departure
/// save has the inventory at the leave; a save that failed to load is never overwritten; a joining
/// member of the same Account continues from the newer state of a replaced or just departed member;
/// a join that loaded the save of a Game World the Room left loads the current one; a failed final
/// batch of a World the Room left is written once more, departed Players' failed saves included.
/// </summary>
public sealed class SaveContinuityTests
{
    private const string Arena = "level.arena";

    private static (AuthorityKit Kit, RecordingWriter Writer) NewKit(bool? autoComplete = true)
    {
        var writer = new RecordingWriter { AutoComplete = autoComplete };
        var provider = new ServiceCollection().AddSingleton<IPersistenceWriter>(writer).BuildServiceProvider();
        var kit = new AuthorityKit(AuthorityKit.Level(spawnPoints: [AuthorityKit.SpawnPoint(0, 0)]), provider: provider);
        kit.Levels.Levels[Arena] = AuthorityKit.Level(Arena, [AuthorityKit.SpawnPoint(10, 10)]);
        return (kit, writer);
    }

    private static PlayerInventory InventoryOf(Room room, Player player) => room.GameplayOf(player.PlayerId)!.Inventory;

    private static IReadOnlyList<PlayerSave> SavesOf(RecordingWriter writer, Player player) =>
        [.. writer.Batches.SelectMany(batch => batch.Saves).Where(save => save.AccountId == player.AccountId)];

    [Fact]
    public async Task ADepartureSaveCarriesTheInventoryAtTheLeave()
    {
        var (kit, writer) = NewKit();
        await using var _ = kit;
        var (a, clientA, room, _) = kit.Join();
        kit.Join(); // Keeps the Room open.
        kit.Place(room, a, clientA, 1, 1);
        InventoryOf(room, a).Add("marble", 3);

        Assert.Null(kit.Kit.Manager.Leave(a, new LeaveRoom { RequestId = 2 }));
        kit.Tick(room);

        Assert.Equal(3, SavesOf(writer, a)[^1].Inventory.Where(slot => slot.ItemId == "marble").Sum(slot => slot.Count));
    }

    [Fact]
    public async Task AGraceExpirySaveCarriesTheInventoryAtTheDrop()
    {
        var (kit, writer) = NewKit();
        await using var _ = kit;
        var (a, clientA, room, _) = kit.Join();
        kit.Join();
        kit.Place(room, a, clientA, 1, 1);
        InventoryOf(room, a).Add("marble", 2);

        Assert.True(a.TryDetach(clientA, kit.NowMs));
        RoomManager.OnDisconnected(a, clientA);
        kit.Tick(room);
        kit.Wait(kit.Kit.Settings.ResumeGraceMs);
        kit.Tick(room, 2);

        Assert.DoesNotContain(room.Members.Values, member => member.Player == a);
        Assert.Equal(2, SavesOf(writer, a)[^1].Inventory.Where(slot => slot.ItemId == "marble").Sum(slot => slot.Count));
    }

    [Fact]
    public async Task ASaveThatFailedToLoadAtJoinIsNeverWritten()
    {
        var (kit, writer) = NewKit();
        await using var _ = kit;
        const string Account = "acc-failing";
        kit.Saves.Failing.Add(Account);
        var (a, clientA, room, _) = kit.Join(accountId: Account);
        var (b, clientB, _, _) = kit.Join();
        kit.Place(room, a, clientA, 1, 1);
        kit.Place(room, b, clientB, 2, 2);
        InventoryOf(room, a).Add("marble", 1);

        kit.Wait(kit.Kit.Settings.FlushIntervalMs);
        kit.Tick(room, 2);
        Assert.Null(kit.Kit.Manager.Leave(a, new LeaveRoom { RequestId = 2 }));
        kit.Tick(room);

        Assert.NotEmpty(SavesOf(writer, b)); // The flush ran.
        Assert.Empty(SavesOf(writer, a));
    }

    [Fact]
    public async Task ASaveThatFailedToLoadAtALevelChangeIsNeverWritten()
    {
        var (kit, writer) = NewKit();
        await using var _ = kit;
        var (a, clientA, room, _) = kit.Join();
        kit.Place(room, a, clientA, 1, 1);
        kit.Saves.Failing.Add(a.AccountId);

        await ChangeAndStartAsync(kit, room, (a, clientA));
        kit.Place(room, a, clientA, 10.5, 10, Arena);
        InventoryOf(room, a).Add("marble", 1);
        kit.Wait(kit.Kit.Settings.FlushIntervalMs);
        kit.Tick(room, 2);

        Assert.DoesNotContain(SavesOf(writer, a), save => save.WorldId == Arena);
    }

    [Fact]
    public async Task AReplacingJoinContinuesFromTheReplacedMembersLiveState()
    {
        var (kit, _) = NewKit();
        await using var __ = kit;
        const string Account = "acc-twice";
        var (first, firstClient, room, _) = kit.Join(accountId: Account);
        kit.Place(room, first, firstClient, 1, 1);
        InventoryOf(room, first).Add("marble", 2);

        var (second, secondClient) = kit.Kit.Connect(Account);
        Assert.Null(kit.Kit.Manager.QuickJoin(second, secondClient, new QuickJoin { RequestId = 1, Level = AuthorityKit.Yard }));
        kit.Tick(room);

        Assert.Equal(DisconnectReason.Replaced, firstClient.DisconnectedWith);
        Assert.Equal(2, InventoryOf(room, second).Count("marble"));
    }

    [Fact]
    public async Task ARejoinBeforeTheDepartureSaveIsCommittedContinuesFromIt()
    {
        var (kit, writer) = NewKit(autoComplete: null);
        await using var _ = kit;
        const string Account = "acc-back";
        var (a, clientA, room, _) = kit.Join(accountId: Account);
        kit.Join();
        kit.Place(room, a, clientA, 1, 1);
        InventoryOf(room, a).Add("marble", 4);
        Assert.Null(kit.Kit.Manager.Leave(a, new LeaveRoom { RequestId = 2 }));
        kit.Tick(room);
        Assert.Single(SavesOf(writer, a)); // Queued, not committed: the store still has nothing.

        var (again, againClient) = kit.Kit.Connect(Account);
        Assert.Null(kit.Kit.Manager.QuickJoin(again, againClient, new QuickJoin { RequestId = 3, Level = AuthorityKit.Yard }));
        kit.Tick(room);

        Assert.Equal(4, InventoryOf(room, again).Count("marble"));
    }

    [Fact]
    public async Task AJoinThatLoadedTheSaveOfALeftWorldLoadsTheCurrentOne()
    {
        var (kit, writer) = NewKit();
        await using var _ = kit;
        var (a, clientA, room, _) = kit.Join();
        kit.Place(room, a, clientA, 1, 1);
        const string Late = "acc-late";
        kit.Saves.Saves[Late + "|" + AuthorityKit.Yard] = Save(Late, AuthorityKit.Yard, "marble", 5);
        kit.Saves.Saves[Late + "|" + Arena] = Save(Late, Arena, "gem", 1);
        var gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        kit.Saves.Gates[Late] = gate.Task;

        // The join reads the Room's Level (the yard) and waits in its save load while the Room changes Level.
        var (b, clientB) = kit.Kit.Connect(Late);
        var joining = Task.Run(() => kit.Kit.Manager.Join(b, clientB, new JoinRoom { RequestId = 1, RoomId = room.Id }), TestContext.Current.CancellationToken);
        await ChangeAndStartAsync(kit, room, (a, clientA));
        kit.Tick(room);
        Assert.Equal(LevelFlowPhase.Idle, room.LevelFlow);
        kit.Saves.Gates.Remove(Late);
        gate.SetResult();
        Assert.Null(await joining);

        await kit.TickUntilAsync(room, () => room.Members.Values.Any(member => member.Player == b && member.SaveLoaded));
        Assert.Equal(0, InventoryOf(room, b).Count("marble"));
        Assert.Equal(1, InventoryOf(room, b).Count("gem"));
        kit.Place(room, b, clientB, 10.5, 10, Arena);
        kit.Wait(kit.Kit.Settings.FlushIntervalMs);
        kit.Tick(room, 2);
        Assert.All(SavesOf(writer, b), save => Assert.DoesNotContain(save.Inventory, slot => slot.ItemId == "marble"));
    }

    [Fact]
    public async Task AFailedFinalBatchOfALeftWorldIsWrittenOnceMore()
    {
        var (kit, writer) = NewKit(autoComplete: null);
        await using var _ = kit;
        var (a, clientA, room, _) = kit.Join();
        kit.Place(room, a, clientA, 1, 1);
        InventoryOf(room, a).Add("marble", 1);

        Assert.Null(room.TryChangeLevel(a.PlayerId, Arena, LevelChangeReason.Change, null));
        await kit.TickUntilAsync(room, () => room.Level == Arena);
        var final = writer.Batches.Single(batch => batch.WorldId == AuthorityKit.Yard);
        RecordingWriter.Complete(final, succeeded: false);
        kit.Tick(room);

        var retry = writer.Batches[^1];
        Assert.NotEqual(final.Id, retry.Id);
        Assert.Equal(AuthorityKit.Yard, retry.WorldId);
        Assert.Equal(a.AccountId, Assert.Single(retry.Saves).AccountId);

        RecordingWriter.Complete(retry, succeeded: false);
        kit.Tick(room);
        Assert.Same(retry, writer.Batches[^1]); // Once more only.
    }

    [Fact]
    public async Task ADepartureSaveThatFailsAfterALevelChangeIsWrittenOnceMore()
    {
        var (kit, writer) = NewKit(autoComplete: null);
        await using var _ = kit;
        var (a, clientA, room, _) = kit.Join();
        var (b, clientB, _, _) = kit.Join();
        kit.Place(room, a, clientA, 1, 1);
        kit.Place(room, b, clientB, 2, 2);
        Assert.Null(kit.Kit.Manager.Leave(b, new LeaveRoom { RequestId = 2 }));
        kit.Tick(room);
        var departure = SavesBatch(writer, b);

        Assert.Null(room.TryChangeLevel(a.PlayerId, Arena, LevelChangeReason.Change, null));
        await kit.TickUntilAsync(room, () => room.Level == Arena);
        RecordingWriter.Complete(departure, succeeded: false); // Fails once the Room runs another World.
        kit.Tick(room);

        var retry = SavesBatch(writer, b);
        Assert.NotEqual(departure.Id, retry.Id);
        Assert.Equal(AuthorityKit.Yard, Assert.Single(retry.Saves).WorldId);
    }

    private static PersistenceBatch SavesBatch(RecordingWriter writer, Player player) =>
        writer.Batches.Last(batch => batch.Saves.Any(save => save.AccountId == player.AccountId));

    private static PlayerSave Save(string account, string world, string item, int count) =>
        new(account, world, world, new Vector3d(1, 0, 1), QuaternionD.Identity, [new InventorySlotState(item, count)], new Dictionary<string, byte[]>());

    /// <summary>Changes the Room to the arena and starts <paramref name="member"/> there.</summary>
    private static async Task ChangeAndStartAsync(AuthorityKit kit, Room room, (Player P, FakeRoomClient C) member)
    {
        Assert.Null(room.TryChangeLevel(member.P.PlayerId, Arena, LevelChangeReason.Change, null));
        await kit.TickUntilAsync(room, () => member.C.Messages.OfType<LevelChange>().Any());
        var change = member.C.Messages.OfType<LevelChange>().Last();
        RoomManager.PostToRoom(member.P, new LevelReadyCommand(member.P, member.C, change.ChangeId, Arena));
        await kit.TickUntilAsync(room, () => member.C.Messages.OfType<LevelStart>().Any());
    }
}
