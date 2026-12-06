using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Testing;
using ToyGame.Server.Generated;
using ToyGame.Server.Rules;
using Xunit;

namespace ToyGame.Server.Tests;

/// <summary>
/// <see cref="LevelCompleteHooks"/>: when a Room moves on to the next meadow (a portal calls the
/// built-in <c>ChangeLevel</c>), every member hears <c>LevelComplete</c>. The first test runs a real
/// Room with <see cref="RoomFixture"/>; the others drive the hook directly with a small stand-in
/// Room that records what it sends.
/// </summary>
public sealed class LevelCompleteTests
{
    [Fact]
    public async Task EveryMemberHearsLevelCompleteWhenTheRoomMovesOn()
    {
        await using var fixture = await RoomFixture.StartAsync(
            new RoomFixtureOptions { ContentRoot = GameContent.Root, Level = "level.meadow-1" },
            engine => engine.AddToyGameRules());
        var ada = fixture.Join("Ada");
        var ben = fixture.Join("Ben");

        fixture.ChangeLevel("level.meadow-2");

        Assert.Equal("level.meadow-2", fixture.Room.Level);
        foreach (var player in new[] { ada, ben })
        {
            var completed = Assert.Single(player.Events(GameProtocol.LevelComplete));
            Assert.Equal(("level.meadow-1", "level.meadow-2"), (completed.Completed, completed.Next));
        }
    }

    [Fact]
    public async Task TheFirstLevelCompletesNothingAndEachLaterOneCompletesThePrevious()
    {
        var hooks = new LevelCompleteHooks();
        var room = new RecordingRoom { Level = "level.meadow-1" };

        await hooks.OnLevelStartedAsync(room);
        room.Level = "level.meadow-2";
        await hooks.OnLevelStartedAsync(room);
        room.Level = "level.meadow-3";
        await hooks.OnLevelStartedAsync(room);

        Assert.Equal(
            [("level.meadow-1", "level.meadow-2"), ("level.meadow-2", "level.meadow-3")],
            room.Sent.Select(sent => (sent.Completed, sent.Next)));
    }

    [Fact]
    public async Task RoomsAreTrackedApart()
    {
        var hooks = new LevelCompleteHooks();
        var first = new RecordingRoom { Id = "room-1", Level = "level.meadow-1" };
        var second = new RecordingRoom { Id = "room-2", Level = "level.meadow-2" };

        await hooks.OnLevelStartedAsync(first);
        await hooks.OnLevelStartedAsync(second);

        Assert.Empty(first.Sent);
        Assert.Empty(second.Sent);
    }

    /// <summary>A Room that records the <c>LevelComplete</c> events sent to every member.</summary>
    private sealed class RecordingRoom : IGameRoom
    {
        public List<LevelCompleteEvent> Sent { get; } = [];

        public string Id { get; init; } = "room-1";

        public string Level { get; set; } = "";

        public string WorldId => "";

        public uint ServerTick => 0;

        public long ServerTimeMs => 0;

        public IReadOnlyList<IRoomPlayer> Players => [];

        public IRoomEntities Entities => throw new NotSupportedException();

        public IEditLayers Edits => throw new NotSupportedException();

        public IGameTables Tables => throw new NotSupportedException();

        public void SendEvent<T>(GameEventDescriptor<T> gameEvent, T payload, IRoomPlayer? to = null)
        {
            Assert.Null(to);
            Assert.Equal(GameProtocol.LevelComplete.Tag, gameEvent.Tag);
            Sent.Add(Assert.IsType<LevelCompleteEvent>(payload));
        }

        public Task ChangeLevelAsync(string level, LevelChangeReason reason = LevelChangeReason.Change) =>
            throw new NotSupportedException();
    }
}
