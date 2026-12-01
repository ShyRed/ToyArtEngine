using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Tests.Protocol.Generated;
using Xunit;
using static ToyArtEngine.Server.Tests.Gameplay.GameplayTestKit;

namespace ToyArtEngine.Server.Tests.Gameplay;

/// <summary>
/// M10 contract §8.1, §8.4 (SEC-08): the Room's Game Action dispatch: unknown tags, malformed
/// payloads, rate, cooldown, the pending limit and the placed-character precondition are refused
/// with their codes before a handler runs; results and Game errors reach the caller.
/// </summary>
public sealed class GameActionDispatchTests
{
    private static readonly CollectMarbleResult Collected = new() { ItemId = "marble", Count = 1, Total = 1 };

    [Fact]
    public async Task ASuccessfulHandlerAnswersWithItsEncodedResult()
    {
        await using var kit = new GameplayTestKit((kit, services) =>
            kit.Handle(services, GameProtocol.CollectMarble, (context, request) => Outcomes.Ok(new CollectMarbleResult { ItemId = request.StableId, Count = 2, Total = 3 })));
        var (player, client, room) = kit.Join();

        Call(player, client, GameProtocol.CollectMarble, Collect("m-7"), 5);
        room.Tick(1100);

        var result = ResultOf(client, 5)!;
        Assert.True(result.Ok);
        Assert.Equal(GameProtocol.CollectMarble.Tag, result.ActionTag);
        Assert.Null(result.Error);
        Assert.Equal(new CollectMarbleResult { ItemId = "m-7", Count = 2, Total = 3 }, GameProtocol.CollectMarble.Result.Decode(result.Payload));
        Assert.Equal(1, kit.Rooms.Metrics.Sum("toyart.gameplay.actions", "outcome=ok"));
    }

    [Fact]
    public async Task AFailureCarriesTheGameErrorsCodeKeyAndParameters()
    {
        await using var kit = new GameplayTestKit((kit, services) => kit.Handle(services, GameProtocol.CollectMarble, (context, _) =>
            Outcomes.Fail<CollectMarbleResult>(GameError.From(GameProtocol.CollectMarbleErrors.NotInReach, ("distance", "3.5")))));
        var (player, client, room) = kit.Join();

        Call(player, client, GameProtocol.CollectMarble, Collect(), 2);
        room.Tick(1100);

        var result = ResultOf(client, 2)!;
        Assert.False(result.Ok);
        Assert.Empty(result.Payload);
        Assert.Equal("TOY1001", result.Error!.Code);
        Assert.Equal("game.errors.notInReach", result.Error.Key);
        Assert.Equal("3.5", Param(result.Error, "distance"));
    }

    [Fact]
    public async Task AHandlerReturningTheDefaultOutcomeAnswersTae8923()
    {
        await using var kit = new GameplayTestKit((kit, services) =>
            kit.Handle(services, GameProtocol.CollectMarble, (context, _) => ValueTask.FromResult(default(GameActionOutcome<CollectMarbleResult>))));
        var (player, client, room) = kit.Join();

        Call(player, client, GameProtocol.CollectMarble, Collect(), 3);
        room.Tick(1100);

        Assert.Equal(ToyArtErrorCodes.GameActionFailed, ErrorOf(client, 3).Code);
        Assert.Equal(1, kit.Rooms.Metrics.Sum("toyart.gameplay.actions", "outcome=" + ToyArtErrorCodes.GameActionFailed));
    }

    [Fact]
    public async Task AnUnknownTagIsRefusedWithTae8919()
    {
        await using var kit = new GameplayTestKit();
        var (player, client, room) = kit.Join();

        CallRaw(player, client, 10999, [0x90], 3);
        room.Tick(1100);

        var error = ErrorOf(client, 3);
        Assert.Equal(ToyArtErrorCodes.UnknownGameTag, error.Code);
        Assert.Equal("engine.errors.unknownAction", error.Key);
        Assert.Equal(10999, ResultOf(client, 3)!.ActionTag);
    }

    [Fact]
    public async Task AMalformedPayloadIsRefusedWithTae8920BeforeTheHandlerRuns()
    {
        var ran = false;
        await using var kit = new GameplayTestKit((kit, services) => kit.Handle(services, GameProtocol.CollectMarble, (context, _) =>
        {
            ran = true;
            return Outcomes.Ok(Collected);
        }));
        var (player, client, room) = kit.Join();

        CallRaw(player, client, GameProtocol.CollectMarble.Tag, [0xc1], 4);
        CallRaw(player, client, GameProtocol.CollectMarble.Tag, [0x92, 0x01, 0xc0], 5); // stableId must be a string
        room.Tick(1100);

        Assert.False(ran);
        Assert.Equal(ToyArtErrorCodes.GamePayloadMalformed, ErrorOf(client, 4).Code);
        Assert.Equal("engine.errors.gamePayloadMalformed", ErrorOf(client, 5).Key);
    }

    [Fact]
    public async Task TheRateLimitRefusesCallsBeyondMaxPerSecondWithTae8921()
    {
        await using var kit = new GameplayTestKit((kit, services) =>
            kit.Handle(services, GameProtocol.CollectMarble, (_, _) => Outcomes.Ok(Collected), options => options.MaxPerSecond = 2));
        var (player, client, room) = kit.Join();

        for (uint requestId = 1; requestId <= 3; requestId++)
        {
            Call(player, client, GameProtocol.CollectMarble, Collect(), requestId);
        }

        room.Tick(1100);
        Assert.True(ResultOf(client, 1)!.Ok);
        Assert.True(ResultOf(client, 2)!.Ok);
        Assert.Equal(ToyArtErrorCodes.GameActionRefused, ErrorOf(client, 3).Code);
        Assert.Equal("rate", Param(ErrorOf(client, 3), "reason"));

        Call(player, client, GameProtocol.CollectMarble, Collect(), 4);
        room.Tick(1600); // Half a second refills one token.
        Assert.True(ResultOf(client, 4)!.Ok);
    }

    [Fact]
    public async Task TheCooldownRefusesACallTooSoonAfterThePrevious()
    {
        await using var kit = new GameplayTestKit((kit, services) =>
            kit.Handle(services, GameProtocol.CollectMarble, (_, _) => Outcomes.Ok(Collected), options => options.Cooldown = TimeSpan.FromSeconds(1)));
        var (player, client, room) = kit.Join();

        Call(player, client, GameProtocol.CollectMarble, Collect(), 1);
        room.Tick(2000);
        Call(player, client, GameProtocol.CollectMarble, Collect(), 2);
        room.Tick(2999);
        Call(player, client, GameProtocol.CollectMarble, Collect(), 3);
        room.Tick(3000);

        Assert.True(ResultOf(client, 1)!.Ok);
        Assert.Equal("cooldown", Param(ErrorOf(client, 2), "reason"));
        Assert.True(ResultOf(client, 3)!.Ok);
    }

    [Fact]
    public async Task MoreThanTheMaxPendingActionsAreRefusedWithTae8924()
    {
        var never = new TaskCompletionSource<GameActionOutcome<CollectMarbleResult>>();
        await using var kit = new GameplayTestKit(
            (kit, services) => kit.Handle(services, GameProtocol.CollectMarble, (_, _) => new ValueTask<GameActionOutcome<CollectMarbleResult>>(never.Task)),
            options => options.Realtime.MaxPendingActionsPerPlayer = 2);
        var (player, client, room) = kit.Join();

        for (uint requestId = 1; requestId <= 3; requestId++)
        {
            Call(player, client, GameProtocol.CollectMarble, Collect(), requestId);
        }

        room.Tick(1100);

        Assert.Null(ResultOf(client, 1));
        Assert.Null(ResultOf(client, 2));
        Assert.Equal(ToyArtErrorCodes.TooManyPendingActions, ErrorOf(client, 3).Code);
        Assert.Equal("engine.errors.tooManyPendingActions", ErrorOf(client, 3).Key);
    }

    [Fact]
    public async Task AnUnplacedPlayerCharacterIsRefusedUnlessTheActionAllowsIt()
    {
        await using var kit = new GameplayTestKit((kit, services) =>
        {
            kit.Handle(services, GameProtocol.CollectMarble, (_, _) => Outcomes.Ok(Collected));
            kit.Handle(services, GameProtocol.StoreBlob, (_, _) => Outcomes.Ok(new StoreBlobResult()), options => options.RequirePlacedCharacter = false);
        });
        var (player, client, room) = kit.Join(placed: false);

        Call(player, client, GameProtocol.CollectMarble, Collect(), 1);
        Call(player, client, GameProtocol.StoreBlob, new StoreBlobRequest { Seq = 1 }, 2);
        room.Tick(1100);

        Assert.Equal(ToyArtErrorCodes.GameActionRefused, ErrorOf(client, 1).Code);
        Assert.Equal("unplaced", Param(ErrorOf(client, 1), "reason"));
        Assert.True(ResultOf(client, 2)!.Ok);
    }

    [Fact]
    public async Task HandlersSeeTheCallerTheRoomAndTheTick()
    {
        GameActionContext? seen = null;
        await using var kit = new GameplayTestKit((kit, services) => kit.Handle(services, GameProtocol.CollectMarble, (context, _) =>
        {
            seen = context;
            return Outcomes.Ok(Collected);
        }));
        var (player, client, room) = kit.Join();

        Call(player, client, GameProtocol.CollectMarble, Collect(), 1);
        var tick = room.ServerTick;
        room.Tick(1234);

        Assert.NotNull(seen);
        Assert.Equal(player.PlayerId, seen.Player.PlayerId);
        Assert.Equal(player.AccountId, seen.Player.AccountId);
        Assert.True(seen.Player.Connected);
        Assert.Equal(player.NetId, seen.Player.CharacterNetId);
        Assert.Equal(new Vector3d(1, 0, 1), seen.Player.CharacterPosition);
        Assert.Equal(room.Id, seen.Room.Id);
        Assert.Equal("level.test", seen.Room.Level);
        Assert.Equal(tick, seen.ServerTick);
        Assert.Equal(1234, seen.ServerTimeMs);
        Assert.Equal([player.PlayerId], seen.Room.Players.Select(member => member.PlayerId));
        Assert.True(seen.Room.Entities.TryGet(player.NetId, out var character));
        Assert.True(character.Placed);
        Assert.Single(seen.Room.Entities.Near(new Vector3d(1, 0, 1), 0.5));
        Assert.Empty(seen.Room.Entities.Near(new Vector3d(10, 0, 10), 0.5));
    }

    [Fact]
    public async Task AnActionOfAPlayerNoLongerInTheRoomIsAnsweredWithNotInRoom()
    {
        await using var kit = new GameplayTestKit((kit, services) => kit.Handle(services, GameProtocol.CollectMarble, (_, _) => Outcomes.Ok(Collected)));
        var (player, client, room) = kit.Join();
        var (other, otherClient) = kit.Rooms.Connect();

        room.Post(new ToyArtEngine.Server.Rooms.GameActionCommand(other, otherClient, new ToyArtEngine.Protocol.GameAction { RequestId = 9, ActionTag = GameProtocol.CollectMarble.Tag, Payload = GameProtocol.CollectMarble.Request.Encode(Collect()) }));
        room.Tick(1100);

        Assert.Equal("engine.errors.notInRoom", ErrorOf(otherClient, 9).Key);
        Assert.Empty(client.Messages.OfType<ToyArtEngine.Protocol.GameActionResult>());
        _ = player;
    }
}
