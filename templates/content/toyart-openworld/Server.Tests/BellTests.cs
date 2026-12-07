using ToyArtEngine.Server.Gameplay;
using ToyGame.Server.Generated;
using ToyGame.Server.Rules;
using Xunit;

namespace ToyGame.Server.Tests;

/// <summary>
/// The bell's Rule Handler (Rules/RingBellHandler.cs): only a Player next to the bell rings it, and
/// the first ring starts the spring transformation for every Player in the same Tick.
/// </summary>
public sealed class BellTests
{
    [Fact]
    public async Task RingingTheBellSendsSpringToBothPlayersInTheSameTick()
    {
        await using var fixture = await Meadow.StartAsync();
        var ada = fixture.Join("Ada");
        var ben = fixture.Join("Ben");
        Meadow.WaitForTheCamp(fixture);
        var bell = Meadow.PositionOf(fixture, RingBellHandler.Bell);

        Meadow.WalkTo(ada, bell with { X = bell.X + 20 });
        var tooFar = await fixture.CallAsync(ada, GameProtocol.RingBell, new RingBellRequest());
        Meadow.WalkTo(ada, bell with { Z = bell.Z + 1.5 });
        var first = await fixture.CallAsync(ada, GameProtocol.RingBell, new RingBellRequest());
        var second = await fixture.CallAsync(ada, GameProtocol.RingBell, new RingBellRequest());

        Assert.Equal(GameProtocol.RingBellErrors.NotInReach.Code, tooFar.Error?.Code);
        Assert.True(first.Result?.Started);
        Assert.False(second.Result?.Started); // Spring came already: the bell just rings.
        var toAda = Assert.Single(ada.Events(EngineActions.WorldTransformationStarted));
        var toBen = Assert.Single(ben.Events(EngineActions.WorldTransformationStarted));
        Assert.Equal(RingBellHandler.Transformation, toAda.Id);
        Assert.Equal((toAda.ServerTick, toAda.StartTimeMs), (toBen.ServerTick, toBen.StartTimeMs));
        Assert.Equal(1, fixture.Room.Flags.Get("springArrived"));
    }
}
