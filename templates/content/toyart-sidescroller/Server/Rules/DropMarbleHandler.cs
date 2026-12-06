using ToyArtEngine.Server.Gameplay;
using ToyGame.Server.Generated;

namespace ToyGame.Server.Rules;

/// <summary>
/// The Rule Handler of <c>DropMarble</c>: takes one marble from the Player's inventory and places a
/// new <c>prefab.marble</c> at the Player Character's position through the Game World's Edit Layer.
/// The placed marble has a new Stable ID (the result), every client spawns it, anyone can collect it
/// again, and it is still there after a restart.
/// </summary>
public sealed class DropMarbleHandler : IGameActionHandler<DropMarbleRequest, DropMarbleResult>
{
    /// <inheritdoc/>
    public ValueTask<GameActionOutcome<DropMarbleResult>> HandleAsync(GameActionContext context, DropMarbleRequest request)
    {
        ArgumentNullException.ThrowIfNull(context);
        return ValueTask.FromResult(Drop(context.Room, context.Player));
    }

    private static GameActionOutcome<DropMarbleResult> Drop(IGameRoom room, IRoomPlayer player)
    {
        // The engine runs this action only for a placed Player Character (RequirePlacedCharacter).
        if (player.Inventory.Count(Marbles.Item) < 1 || player.CharacterPosition is not { } at)
        {
            return GameError.From(GameProtocol.DropMarbleErrors.Empty);
        }

        // Place first: when the Edit Layer refuses (TAE8940, its op limit), the Player keeps the marble.
        var stableId = room.Edits.Place(Marbles.Prefab, at);
        player.Inventory.Remove(Marbles.Item, 1);
        return new DropMarbleResult { StableId = stableId };
    }
}
