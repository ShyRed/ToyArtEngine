using ToyArtEngine.Server.Gameplay;
using ToyGame.Server.Generated;

namespace ToyGame.Server.Rules;

/// <summary>
/// The Rule Handler of <c>RingBell</c>: a Player whose Character stands within <see cref="Reach"/>
/// of the meadow bell rings it, and the first ring starts the World Transformation Event
/// <see cref="Transformation"/> for every Player in the Room in the same Tick. The engine sets the
/// transformation's world Flag (<c>springArrived</c>), so later rings start nothing and Players who
/// join later see spring at once.
/// </summary>
public sealed class RingBellHandler : IGameActionHandler<RingBellRequest, RingBellResult>
{
    /// <summary>The bell's Stable ID in the meadow Level (<c>client/content/levels/meadow.level.json</c>).</summary>
    public const string Bell = "bell";

    /// <summary>The World Transformation Event the bell starts (<c>client/content/transformations/spring.transformation.json</c>).</summary>
    public const string Transformation = "transformation.spring";

    /// <summary>How far from the Player Character the bell can be rung, in metres (the prompt shows within 2 m).</summary>
    public const double Reach = 3;

    /// <inheritdoc/>
    public ValueTask<GameActionOutcome<RingBellResult>> HandleAsync(GameActionContext context, RingBellRequest request)
    {
        ArgumentNullException.ThrowIfNull(context);
        return ValueTask.FromResult(Ring(context.Room, context.Player));
    }

    private static GameActionOutcome<RingBellResult> Ring(IGameRoom room, IRoomPlayer player)
    {
        // The bell is networked (simulation server), so the server knows where it stands.
        if (!room.Entities.TryGetByStableId(Bell, out var bell)
            || player.CharacterPosition is not { } at
            || !bell.Placed
            || at.DistanceTo(bell.Position) > Reach)
        {
            return GameError.From(GameProtocol.RingBellErrors.NotInReach);
        }

        // False when spring came already: the bell just rings.
        return new RingBellResult { Started = room.Transformations.Start(Transformation) };
    }
}
