using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Realtime;
using Xunit;
using static ToyArtEngine.Server.Tests.Gameplay.GameplayTestKit;

namespace ToyArtEngine.Server.Tests.Gameplay;

/// <summary>
/// M10 contract §8.6: the built-in <c>ChangeLevel</c> follows <c>Realtime:LevelChange</c> (the host,
/// any Player, or nobody: TAE8932), and <c>SaveNow</c> answers after the writer committed, with the
/// <c>Saved</c> event, a 5 s cooldown and TAE8937 when the write failed.
/// </summary>
public sealed class BuiltInActionTests
{
    private static readonly ChangeLevelRequest ToYard = new() { Level = "level.yard", Reason = LevelChangeReason.Change };

    [Fact]
    public async Task UnderTheHostPolicyOnlyTheHostMayChangeLevel()
    {
        await using var kit = new GameplayTestKit();
        var (host, hostClient, room) = kit.Join();
        var (guest, guestClient) = kit.Rooms.Connect();
        kit.Rooms.QuickJoin(guest, guestClient, nowMs: 1100);

        Call(guest, guestClient, EngineActions.ChangeLevel, ToYard, 1);
        Call(host, hostClient, EngineActions.ChangeLevel, ToYard, 2);
        room.Tick(1200);

        Assert.Equal(host.PlayerId, room.CurrentHostPlayerId());
        Assert.Equal(ToyArtErrorCodes.LevelChangeRefused, ErrorOf(guestClient, 1).Code);
        Assert.Equal("engine.errors.levelChangeRefused", ErrorOf(guestClient, 1).Key);
        Assert.Equal("notHost", Param(ErrorOf(guestClient, 1), "reason"));
        AssertPermitted(hostClient, 2);
    }

    [Fact]
    public async Task TheEarliestMemberBecomesHostWhenTheCreatorLeaves()
    {
        await using var kit = new GameplayTestKit();
        var (host, _, room) = kit.Join();
        var (guest, guestClient) = kit.Rooms.Connect();
        kit.Rooms.QuickJoin(guest, guestClient, nowMs: 1100);

        room.Post(new LeaveCommand(host, 0, Silent: true));
        Call(guest, guestClient, EngineActions.ChangeLevel, ToYard, 1);
        room.Tick(1200);

        Assert.Equal(guest.PlayerId, room.CurrentHostPlayerId());
        AssertPermitted(guestClient, 1);
    }

    [Fact]
    public async Task UnderAnyPlayerEveryMemberMayChangeLevel()
    {
        await using var kit = new GameplayTestKit(configure: options => options.Realtime.LevelChange = RealtimeOptions.AnyPlayerLevelChange);
        var (_, _, room) = kit.Join();
        var (guest, guestClient) = kit.Rooms.Connect();
        kit.Rooms.QuickJoin(guest, guestClient, nowMs: 1100);

        Call(guest, guestClient, EngineActions.ChangeLevel, ToYard, 1);
        room.Tick(1200);

        AssertPermitted(guestClient, 1);
    }

    [Fact]
    public async Task UnderServerOnlyNoPlayerMayChangeLevel()
    {
        await using var kit = new GameplayTestKit(configure: options => options.Realtime.LevelChange = RealtimeOptions.ServerOnlyLevelChange);
        var (host, client, room) = kit.Join();

        Call(host, client, EngineActions.ChangeLevel, ToYard, 1);
        room.Tick(1200);

        Assert.Equal("serverOnly", Param(ErrorOf(client, 1), "reason"));
    }

    [Fact]
    public async Task AnInvalidLevelKeyIsRefused()
    {
        await using var kit = new GameplayTestKit();
        var (host, client, room) = kit.Join();

        Call(host, client, EngineActions.ChangeLevel, new ChangeLevelRequest { Level = "Not A Key" }, 1);
        room.Tick(1200);

        Assert.Equal(ToyArtErrorCodes.LevelChangeRefused, ErrorOf(client, 1).Code);
        Assert.Equal("invalidLevel", Param(ErrorOf(client, 1), "reason"));
    }

    [Fact]
    public async Task SaveNowWithoutPersistenceAnswersAtOnce()
    {
        await using var kit = new GameplayTestKit();
        var (player, client, room) = kit.Join();

        Call(player, client, EngineActions.SaveNow, new SaveNowRequest(), 1);
        room.Tick(5000);

        Assert.Equal(5000, EngineActions.SaveNow.Result.Decode(ResultOf(client, 1)!.Payload).SavedAtMs);
        Assert.Empty(Events(client, EngineActions.Saved.Tag));
    }

    [Fact]
    public async Task SaveNowAnswersAfterTheWriterCommittedAndSendsSaved()
    {
        var saves = new FakeSaveRequests();
        await using var kit = new GameplayTestKit((_, services) => services.AddSingleton<IPlayerSaveRequests>(saves));
        var (player, client, room) = kit.Join();

        Call(player, client, EngineActions.SaveNow, new SaveNowRequest(), 1);
        room.Tick(5000);
        room.Tick(5050);
        Assert.Null(ResultOf(client, 1));
        var (queuedRoom, member, ticket) = Assert.Single(saves.Queued);
        Assert.Same(room, queuedRoom);
        Assert.Equal(player.PlayerId, member.Player.PlayerId);

        ticket.Complete(5077);
        room.Tick(5100);

        var result = ResultOf(client, 1)!;
        Assert.True(result.Ok);
        Assert.Equal(5077, EngineActions.SaveNow.Result.Decode(result.Payload).SavedAtMs);
        Assert.Equal(5077, EngineActions.Saved.Payload.Decode(Assert.Single(Events(client, EngineActions.Saved.Tag)).Payload).SavedAtMs);
    }

    [Fact]
    public async Task AFailedSaveAnswersTae8937()
    {
        var saves = new FakeSaveRequests();
        await using var kit = new GameplayTestKit((_, services) => services.AddSingleton<IPlayerSaveRequests>(saves));
        var (player, client, room) = kit.Join();

        Call(player, client, EngineActions.SaveNow, new SaveNowRequest(), 1);
        room.Tick(5000);
        saves.Queued[0].Ticket.Fail();
        room.Tick(5050);

        Assert.Equal(ToyArtErrorCodes.PersistenceWriteFailed, ErrorOf(client, 1).Code);
        Assert.Equal("engine.errors.persistenceWriteFailed", ErrorOf(client, 1).Key);
        Assert.Empty(Events(client, EngineActions.Saved.Tag));
    }

    [Fact]
    public async Task SaveNowHasAFiveSecondCooldown()
    {
        await using var kit = new GameplayTestKit();
        var (player, client, room) = kit.Join();

        Call(player, client, EngineActions.SaveNow, new SaveNowRequest(), 1);
        room.Tick(5000);
        Call(player, client, EngineActions.SaveNow, new SaveNowRequest(), 2);
        room.Tick(9999);
        Call(player, client, EngineActions.SaveNow, new SaveNowRequest(), 3);
        room.Tick(10_000);

        Assert.True(ResultOf(client, 1)!.Ok);
        Assert.Equal("cooldown", Param(ErrorOf(client, 2), "reason"));
        Assert.True(ResultOf(client, 3)!.Ok);
    }

    /// <summary>The permission check passed: the change started, or the Level flow refused it for its own reasons.</summary>
    private static void AssertPermitted(FakeRoomClient client, uint requestId)
    {
        var result = ResultOf(client, requestId);
        var reason = result?.Error is { } error ? Param(error, "reason") : null;
        Assert.True(reason is not ("notHost" or "serverOnly"), $"refused by the permission check: {reason}");
    }

    private sealed class FakeSaveRequests : IPlayerSaveRequests
    {
        public List<(Room Room, RoomMember Member, SaveNowTicket Ticket)> Queued { get; } = [];

        public bool TryQueue(Room room, RoomMember member, SaveNowTicket ticket)
        {
            Queued.Add((room, member, ticket));
            return true;
        }
    }
}
