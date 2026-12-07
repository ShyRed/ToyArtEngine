using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Tests.Protocol.Generated;
using ToyArtEngine.Server.World;
using ToyArtEngine.Testing;
using Xunit;
using GameError = ToyArtEngine.Server.Gameplay.GameError;

namespace ToyArtEngine.Server.Tests.Testing;

/// <summary>
/// QA-16, M16 contract §19.2: <see cref="RoomFixture"/> joins Players at the Level's spawn point,
/// calls Game Actions through the Game's registrations, delivers events, delegates and hands over
/// on Disconnect, keeps a manual clock and runs Critical Generators in-process.
/// </summary>
public sealed class RoomFixtureTests : IDisposable
{
    private readonly FixtureContent _content = new();

    /// <inheritdoc/>
    public void Dispose() => _content.Dispose();

    [Fact]
    public async Task JoinPlacesThePlayerAtTheSpawnPointAndTheClockIsManual()
    {
        await using var fixture = await Start();

        Assert.Throws<InvalidOperationException>(() => fixture.Room);
        Assert.Equal(RoomFixture.StartTimeMs, fixture.NowMs);
        var player = fixture.Join("Ada");

        Assert.Equal(FixtureContent.Yard, fixture.Room.Level);
        var member = Assert.Single(fixture.Room.Players);
        Assert.Equal(("Ada", player.PlayerId), (member.DisplayName, member.PlayerId));
        Assert.Equal(member.PlayerId, player.Player.PlayerId);
        var position = member.CharacterPosition!.Value;
        Assert.Equal(5, position.X, 2);
        Assert.Equal(7, position.Z, 2);
        Assert.True(player.Owns(player.CharacterNetId));
        Assert.Contains(player.CharacterNetId, player.Owned);
        Assert.Equal(RoomFixture.StartTimeMs + (fixture.ServerTick * 50), fixture.NowMs);

        var tick = fixture.ServerTick;
        fixture.Advance(TimeSpan.FromSeconds(1));
        Assert.Equal(tick + 20, fixture.ServerTick);

        player.MoveTo(new Vector3d(10, 0, 12));
        Assert.Equal(12, player.Player.CharacterPosition!.Value.Z, 2);
    }

    [Fact]
    public async Task MoveToWalksALongWayInStepsTheRoomAcceptsAndThrowsWhenCorrected()
    {
        await using var fixture = await Start();
        var player = fixture.Join("Ada"); // At (5, 0, 7).
        var tick = fixture.ServerTick;

        player.MoveTo(new Vector3d(45, 0, 7)); // 40 m: far beyond one Tick's speed allowance.

        Assert.Equal(45, player.Player.CharacterPosition!.Value.X, 2);
        Assert.True(fixture.ServerTick - tick > 1, "a long move walks over several Ticks");
        var error = Assert.Throws<InvalidOperationException>(() => player.MoveTo(new Vector3d(45, 1e7, 7)));
        Assert.Contains("corrected", error.Message, StringComparison.Ordinal);
        Assert.Equal(0, player.Player.CharacterPosition!.Value.Y, 2);
    }

    [Fact]
    public async Task AGameActionAnswersItsCallerAndItsEventReachesEveryMember()
    {
        await using var fixture = await Start(engine => engine
            .AddGameProtocol(GameProtocol.Instance)
            .AddGameActionHandler<CollectMarbleRequest, CollectMarbleResult, MarbleHandler>(GameProtocol.CollectMarble));
        var ada = fixture.Join("Ada");
        var ben = fixture.Join("Ben");

        var outcome = await fixture.CallAsync(ada, GameProtocol.CollectMarble, new CollectMarbleRequest { StableId = "m-1" });
        var refused = await fixture.CallAsync(ben, GameProtocol.CollectMarble, new CollectMarbleRequest { StableId = "gone" });

        Assert.True(outcome.Ok);
        Assert.Equal(("marble", 1), (outcome.Result!.ItemId, outcome.Result.Count));
        Assert.False(refused.Ok);
        Assert.Equal(("TOY1002", "game.errors.alreadyCollected"), (refused.Error!.Code, refused.Error.Key));
        Assert.Equal(["Ada"], ada.Events(GameProtocol.MarbleCollected).Select(collected => collected.PlayerName));
        Assert.Equal(["Ada"], ben.Events(GameProtocol.MarbleCollected).Select(collected => collected.PlayerName));
    }

    [Fact]
    public async Task TheDelegatedNpcIsHandedToTheLowestRttMemberOnDisconnect()
    {
        await using var fixture = await Start();
        var first = fixture.Join("First", rttMs: 80);
        var slow = fixture.Join("Slow", rttMs: 60);
        var fast = fixture.Join("Fast", rttMs: 60);
        fast.RttMs = 20;
        fixture.Tick();
        Assert.True(fixture.Room.Entities.TryGetByStableId("npc", out var info));
        var npc = info.NetId;

        Assert.True(first.Owns(npc), "the only placed member got it, and assignments stay");
        Assert.Contains(npc, first.Owned);

        fixture.Disconnect(first);

        Assert.False(first.Connected);
        Assert.True(fast.Owns(npc));
        Assert.False(slow.Owns(npc));
        Assert.DoesNotContain(npc, first.Owned);
    }

    [Fact]
    public async Task ChangeLevelStartsTheNewLevelForEveryPlayerAndRunsTheLevelStartedHook()
    {
        var hooks = new LevelStartRecorder();
        await using var fixture = await Start(engine => engine.Services.AddSingleton<IRoomHooks>(hooks));
        var ada = fixture.Join("Ada");
        var ben = fixture.Join("Ben");
        var startedBefore = hooks.Levels.Count;

        fixture.ChangeLevel(FixtureContent.Meadow);

        Assert.Equal(FixtureContent.Meadow, fixture.Room.Level);
        Assert.Equal([FixtureContent.Meadow], hooks.Levels.Skip(startedBefore));
        foreach (var player in new[] { ada, ben })
        {
            var position = player.Player.CharacterPosition!.Value;
            Assert.Equal((-4, 9), (Math.Round(position.X, 2), Math.Round(position.Z, 2)));
        }

        ada.MoveTo(new Vector3d(-2, 0, 9));
        Assert.Equal(-2, ada.Player.CharacterPosition!.Value.X, 2);
    }

    [Fact]
    public async Task GenerateAsyncRunsTheLevelRecipeInProcess()
    {
        await using var fixture = await Start(level: FixtureContent.Generated);

        var result = await fixture.GenerateAsync(new ChunkKey(0, 0));
        var again = await fixture.GenerateAsync(new ChunkKey(0, 0), FixtureContent.RecipeName);

        Assert.Equal(FixtureContent.RecipeName, result.Recipe);
        Assert.Equal(["layout", "terrain", "placements", "paths"], result.Outputs.Select(output => output.StepId));
        var paths = result.Outputs[^1];
        Assert.Equal(("walkable", 203), (paths.Generator, paths.Payload.DataTag));
        var walkable = paths.Payload.As<WalkableData>();
        Assert.Equal((128, 128), (walkable.Width, walkable.Depth));
        Assert.Contains(walkable.Cells, cell => cell == 0);
        Assert.Equal(paths.Payload.Hash, again.Outputs[^1].Payload.Hash);
    }

    [Fact]
    public async Task GenerateAsyncNeedsARecipeWhenTheLevelHasNone()
    {
        await using var fixture = await Start();

        await Assert.ThrowsAsync<InvalidOperationException>(() => fixture.GenerateAsync(new ChunkKey(0, 0)));
    }

    [Fact]
    public async Task APersistentFixtureJoinsOverItsOwnDatabase()
    {
        await using var fixture = await Start(persistence: true);

        var player = fixture.Join();

        Assert.Equal(FixtureContent.Yard, fixture.Room.WorldId);
        Assert.True(player.Owns(player.CharacterNetId));
    }

    private Task<RoomFixture> Start(Action<ToyArtEngineBuilder>? addGame = null, string level = FixtureContent.Yard, bool persistence = false) =>
        RoomFixture.StartAsync(new RoomFixtureOptions { ContentRoot = _content.Root, Level = level, Persistence = persistence }, addGame);

    /// <summary>Records the Level of every <c>OnLevelStartedAsync</c>.</summary>
    private sealed class LevelStartRecorder : IRoomHooks
    {
        public List<string> Levels { get; } = [];

        public ValueTask OnLevelStartedAsync(IGameRoom room)
        {
            Levels.Add(room.Level);
            return ValueTask.CompletedTask;
        }
    }

    /// <summary>Collects any marble but "gone", and tells every member who collected it.</summary>
    public sealed class MarbleHandler : IGameActionHandler<CollectMarbleRequest, CollectMarbleResult>
    {
        /// <inheritdoc/>
        public ValueTask<GameActionOutcome<CollectMarbleResult>> HandleAsync(GameActionContext context, CollectMarbleRequest request)
        {
            ArgumentNullException.ThrowIfNull(context);
            ArgumentNullException.ThrowIfNull(request);
            if (request.StableId == "gone")
            {
                return ValueTask.FromResult(GameActionOutcome<CollectMarbleResult>.Failure(GameError.From(GameProtocol.CollectMarbleErrors.Gone)));
            }

            context.Room.SendEvent(GameProtocol.MarbleCollected, new MarbleCollectedEvent { PlayerName = context.Player.DisplayName, Total = 1 });
            return ValueTask.FromResult(GameActionOutcome<CollectMarbleResult>.Success(new CollectMarbleResult { ItemId = "marble", Count = 1, Total = 1 }));
        }
    }
}
