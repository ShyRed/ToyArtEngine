using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using Xunit;

namespace ToyArtEngine.Server.Tests.Gameplay;

/// <summary>
/// M16 contract §15.2, §18.2, §18.4, ADR 0108: <c>Transformations.Start</c> reads the
/// <c>worldTransformation</c> document from content, sets its world Flag, tells every member in the
/// same Tick and every member that joins while it runs (with the original start time), and is
/// idempotent through the Flag.
/// </summary>
public sealed class TransformationTests
{
    private const string Bloom = """
        {
          "type": "worldTransformation",
          "flag": "meadow.bloomed",
          "stages": [
            { "id": "bud", "atS": 0, "style": { "durationS": 0.5 } },
            { "id": "flower", "atS": 0.5, "style": { "durationS": 0.5 } }
          ]
        }
        """;

    [Fact]
    public async Task StartSetsTheFlagAndTellsEveryMemberInTheSameTick()
    {
        await using var kit = new KitTestKit();
        kit.Content.Documents["transformation.bloom"] = Bloom;
        var (_, client, room) = await kit.JoinAsync();
        var (_, otherClient, _) = await kit.JoinAsync(x: 2);

        using (room.EnterRoomThread())
        {
            Assert.True(room.GameRoom.Transformations.Start("transformation.bloom"));
            Assert.Equal(1, room.GameRoom.Flags.Get("meadow.bloomed"));
            Assert.Equal(["transformation.bloom"], room.GameRoom.Transformations.Running);
            Assert.False(room.GameRoom.Transformations.Start("transformation.bloom")); // The Flag is set: idempotent.
        }

        var started = Assert.Single(KitTestKit.Events(client, EngineActions.WorldTransformationStarted));
        Assert.Equal("transformation.bloom", started.Id);
        Assert.Equal(room.ServerTick, started.ServerTick);
        Assert.Single(KitTestKit.Events(otherClient, EngineActions.WorldTransformationStarted));
    }

    [Fact]
    public async Task AJoinerGetsARunningTransformationWithItsStartTimeAndNothingOnceItEnded()
    {
        await using var kit = new KitTestKit();
        kit.Content.Documents["transformation.bloom"] = Bloom;
        var (_, client, room) = await kit.JoinAsync();
        using (room.EnterRoomThread())
        {
            room.GameRoom.Transformations.Start("transformation.bloom");
        }

        var started = Assert.Single(KitTestKit.Events(client, EngineActions.WorldTransformationStarted));
        kit.Tick(room, 3);
        var (_, joiner, _) = await kit.JoinAsync(x: 1);
        var replayed = Assert.Single(KitTestKit.Events(joiner, EngineActions.WorldTransformationStarted));
        Assert.Equal((started.ServerTick, started.StartTimeMs), (replayed.ServerTick, replayed.StartTimeMs));

        kit.Tick(room, 25); // Its length is 1 s.
        using (room.EnterRoomThread())
        {
            Assert.Empty(room.GameRoom.Transformations.Running);
            Assert.Equal(1, room.GameRoom.Flags.Get("meadow.bloomed"));
        }

        var (_, late, _) = await kit.JoinAsync(x: 1);
        Assert.Empty(KitTestKit.Events(late, EngineActions.WorldTransformationStarted));
    }

    [Theory]
    [InlineData("transformation.missing")]
    [InlineData("transformation.broken")]
    [InlineData("dialogue.bloom")]
    public async Task AMissingOrUnusableDocumentIsTae8976(string id)
    {
        await using var kit = new KitTestKit();
        kit.Content.Documents["transformation.broken"] = """{ "type": "worldTransformation", "flag": "x", "stages": [] }""";
        kit.Content.Documents["dialogue.bloom"] = Bloom;
        var (_, _, room) = await kit.JoinAsync();
        using (room.EnterRoomThread())
        {
            var error = Assert.Throws<ToyArtException>(() => room.GameRoom.Transformations.Start(id));
            Assert.Equal(ToyArtErrorCodes.UnknownWorldTransformation, error.Code);
            Assert.Empty(room.GameRoom.Flags.All);
        }
    }
}
