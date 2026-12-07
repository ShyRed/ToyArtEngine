using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal.Kit;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.Tests.Persistence;
using ToyArtEngine.Server.Tests.Realtime;
using ToyArtEngine.Server.Tests.Storage;
using Xunit;

namespace ToyArtEngine.Server.Tests.Gameplay;

/// <summary>
/// M16 contract §18.2, §18.4, ADR 0104: world and player Flags (int32, saturating <c>Add</c>, TAE8975
/// for bad names and a 257th Flag), <c>FlagsChanged</c> in full on join and as deltas at the end of a
/// Tick, world Flags persisted through migration 0006 with the Game World and player Flags in the
/// Player's Game data under <c>flag.&lt;name&gt;</c>.
/// </summary>
public sealed class FlagsTests
{
    private const long FlushMs = 10_000;

    [Fact]
    public async Task FlagsReadZeroUntilSetAndAddSaturates()
    {
        await using var kit = new KitTestKit();
        var (_, _, room) = await kit.JoinAsync();
        using (room.EnterRoomThread())
        {
            var flags = room.GameRoom.Flags;
            Assert.Equal(0, flags.Get("bridge.built"));
            flags.Set("bridge.built", 1);
            Assert.Equal(int.MaxValue, flags.Add("score", int.MaxValue));
            Assert.Equal(int.MaxValue, flags.Add("score", 5));
            Assert.Equal(int.MinValue, flags.Add("debt", int.MinValue));
            Assert.Equal(int.MinValue, flags.Add("debt", -1));
            Assert.Equal(new Dictionary<string, int> { ["bridge.built"] = 1, ["debt"] = int.MinValue, ["score"] = int.MaxValue }, flags.All);
        }
    }

    [Theory]
    [InlineData("")]
    [InlineData("Bridge")]
    [InlineData("bridge.")]
    [InlineData("bridge..built")]
    [InlineData("bridge-built")]
    [InlineData("a2345678901234567890123456789012345678901234567890123456789012345")]
    public async Task AnInvalidNameIsTae8975AndChangesNothing(string name)
    {
        await using var kit = new KitTestKit();
        var (_, _, room) = await kit.JoinAsync();
        using (room.EnterRoomThread())
        {
            var error = Assert.Throws<ToyArtException>(() => room.GameRoom.Flags.Set(name, 1));
            Assert.Equal(ToyArtErrorCodes.InvalidFlag, error.Code);
            Assert.Empty(room.GameRoom.Flags.All);
        }
    }

    [Fact]
    public async Task The257thFlagOfAScopeIsTae8975ButChangingAnExistingOneIsFine()
    {
        await using var kit = new KitTestKit();
        var (_, _, room) = await kit.JoinAsync();
        using (room.EnterRoomThread())
        {
            var flags = room.GameRoom.Players.Single().Flags;
            for (var index = 0; index < FlagStore.MaxFlags; index++)
            {
                flags.Set("f" + index, index);
            }

            Assert.Equal(ToyArtErrorCodes.InvalidFlag, Assert.Throws<ToyArtException>(() => flags.Set("onemore", 1)).Code);
            flags.Set("f0", 7);
            Assert.Equal(7, flags.Get("f0"));
            Assert.Equal(FlagStore.MaxFlags, flags.All.Count);
        }
    }

    [Fact]
    public async Task MembersGetFlagsInFullOnJoinThenDeltasAtTheEndOfTheTick()
    {
        await using var kit = new KitTestKit();
        var (_, client, room) = await kit.JoinAsync();
        using (room.EnterRoomThread())
        {
            room.GameRoom.Flags.Set("bridge.built", 1);
        }

        var (_, otherClient, _) = await kit.JoinAsync(x: 2);
        var joined = KitTestKit.Events(otherClient, EngineActions.FlagsChanged);
        Assert.Contains(joined, change => change.Scope == FlagScope.World && change.Full && change.Flags.Single().Name == "bridge.built");
        Assert.Contains(joined, change => change.Scope == FlagScope.Player && change.Full && change.Flags.Length == 0);

        var before = KitTestKit.Events(client, EngineActions.FlagsChanged).Count;
        var beforeOther = KitTestKit.Events(otherClient, EngineActions.FlagsChanged).Count;
        using (room.EnterRoomThread())
        {
            room.GameRoom.Flags.Add("bells", 2);
            room.GameRoom.Flags.Add("bells", 1);
            room.GameRoom.Players[0].Flags.Set("talks", 4);
        }

        kit.Tick(room);
        var deltas = KitTestKit.Events(client, EngineActions.FlagsChanged).Skip(before).ToList();
        Assert.Equal(2, deltas.Count);
        var world = Assert.Single(deltas, change => change.Scope == FlagScope.World);
        Assert.False(world.Full);
        Assert.Equal(("bells", 3), (world.Flags.Single().Name, world.Flags.Single().Value));
        Assert.Equal(("talks", 4), (deltas.Single(change => change.Scope == FlagScope.Player).Flags.Single().Name, 4));
        var otherDelta = Assert.Single(KitTestKit.Events(otherClient, EngineActions.FlagsChanged).Skip(beforeOther));
        Assert.Equal(FlagScope.World, otherDelta.Scope); // Player Flags go to their Player only.

        kit.Tick(room);
        Assert.Equal(before + 2, KitTestKit.Events(client, EngineActions.FlagsChanged).Count); // Nothing changed: nothing sent.
    }

    [Fact]
    public async Task AGuestSeatSharesItsPrimarysPlayerFlagsWhichReachTheConnection()
    {
        await using var kit = new KitTestKit();
        kit.Content.Documents["dialogue.gate"] = """
            { "type": "dialogue", "start": "ask", "nodes": [
              { "id": "ask", "choices": [{ "id": "greet", "conditions": [{ "flag": "met", "scope": "player", "op": "eq", "value": 1 }], "effects": [{ "flag": "greeted", "scope": "player", "op": "add", "value": 1 }] }] }
            ] }
            """;
        var (player, client, room) = await kit.JoinAsync();
        kit.Rooms.AddLocalPlayer(player, client, slot: 1);
        kit.Tick(room);
        var guest = player.GuestAt(1)!;
        using (room.EnterRoomThread())
        {
            room.GameRoom.Players.Single(member => member.PlayerId == player.PlayerId).Flags.Set("met", 1);
        }

        var before = KitTestKit.Events(client, EngineActions.FlagsChanged).Count;
        GameplayTestKit.Call(guest, client, EngineActions.ChooseDialogue, new ChooseDialogueRequest { Dialogue = "dialogue.gate", Node = "ask", Choice = "greet" }, 1);
        await kit.AnswerAsync(room, client, 1);

        Assert.Equal("", KitTestKit.Result(client, EngineActions.ChooseDialogue, 1).Next); // The guest saw met = 1, as its client does.
        using (room.EnterRoomThread())
        {
            var guestView = room.GameRoom.Players.Single(member => member.PlayerId == guest.PlayerId);
            Assert.Same(guestView.Primary!.Flags, guestView.Flags);
            Assert.Equal(1, guestView.Flags.Get("greeted"));
        }

        var changes = KitTestKit.Events(client, EngineActions.FlagsChanged).Skip(before).Where(change => change.Scope == FlagScope.Player).ToList();
        Assert.Contains(changes, change => change.Flags.Any(flag => flag.Name == "greeted" && flag.Value == 1)); // The connection hears it.
    }

    [Fact]
    public async Task WorldFlagsFlushWithTheGameWorldAndLoadWithIt()
    {
        var stored = GameWorldData.Empty(KitTestKit.Yard) with { Flags = new Dictionary<string, int> { ["gate.open"] = 1 } };
        await using var kit = new KitTestKit(worlds: new FixedWorldStore(stored));
        var (_, client, room) = await kit.JoinAsync();
        var full = KitTestKit.Events(client, EngineActions.FlagsChanged).First(change => change.Scope == FlagScope.World);
        Assert.Equal(("gate.open", 1), (full.Flags.Single().Name, full.Flags.Single().Value));

        using (room.EnterRoomThread())
        {
            room.GameRoom.Flags.Set("bridge.built", 2);
        }

        room.Tick(kit.NowMs + FlushMs + 100);
        var batch = Assert.Single(kit.Writer.Batches, candidate => candidate.WorldFlags.Count > 0);
        Assert.Equal(new Dictionary<string, int> { ["bridge.built"] = 2 }, batch.WorldFlags);
    }

    [Fact]
    public async Task AFailedBatchWritesItsFlagsAgain()
    {
        await using var kit = new KitTestKit();
        kit.Writer.AutoComplete = false;
        var (_, _, room) = await kit.JoinAsync();
        using (room.EnterRoomThread())
        {
            room.GameRoom.Flags.Set("bridge.built", 1);
        }

        room.Tick(kit.NowMs + FlushMs + 100);
        var failed = Assert.Single(kit.Writer.Batches, candidate => candidate.WorldFlags.Count > 0);
        RecordingWriter.Complete(failed, succeeded: false);
        room.Tick(kit.NowMs + FlushMs + 150);
        room.Tick(kit.NowMs + (2 * FlushMs) + 300);

        Assert.Equal(2, kit.Writer.Batches.Count(candidate => candidate.WorldFlags.ContainsKey("bridge.built")));
    }

    [Fact]
    public async Task PlayerFlagsLiveInTheGameDataAndLeaveWithThePlayerSave()
    {
        await using var kit = new KitTestKit();
        var (player, _, room) = await kit.JoinAsync();
        using (room.EnterRoomThread())
        {
            var me = room.GameRoom.Players.Single();
            me.Flags.Set("quest.stage", 3);
            Assert.True(me.Data.TryGet("flag.quest.stage", FlagStore.Int32Codec, out var raw));
            Assert.Equal(3, raw);
        }

        kit.Rooms.Manager.Leave(player, new LeaveRoom { RequestId = 9 });
        kit.Tick(room);

        var save = kit.Writer.Batches.SelectMany(batch => batch.Saves).Single(candidate => candidate.AccountId == player.AccountId);
        Assert.Equal(3, FlagStore.Int32Codec.Decode(save.Data["flag.quest.stage"]));
    }

    [Fact]
    public async Task WorldFlagsRoundTripThroughMigration0006()
    {
        using var temp = new TempDatabase();
        temp.Runner().Run();
        var committer = new PersistenceCommitter(temp.Database);
        var token = TestContext.Current.CancellationToken;
        var now = new DateTimeOffset(2026, 12, 6, 10, 0, 0, TimeSpan.Zero);

        await committer.CommitAsync(Batch(new() { ["gate.open"] = 1, ["bells"] = 5 }), now, token);
        await committer.CommitAsync(Batch(new() { ["bells"] = -2 }), now, token);

        var repository = new WorldFlagRepository(temp.Database);
        Assert.Equal(new Dictionary<string, int> { ["bells"] = -2, ["gate.open"] = 1 }, await repository.ListAsync(KitTestKit.Yard, token));
        Assert.Empty(await repository.ListAsync("level.other", token));
        var store = new DatabaseWorldStore(new EditOpRepository(temp.Database), new WorldEntityRepository(temp.Database), flags: repository);
        Assert.Equal(-2, (await store.LoadAsync(KitTestKit.Yard, token)).Flags["bells"]);
    }

    private static PersistenceBatch Batch(Dictionary<string, int> flags) =>
        new(PersistenceBatch.NextId(), KitTestKit.Yard, [], [], [], [], null) { WorldFlags = flags };
}
