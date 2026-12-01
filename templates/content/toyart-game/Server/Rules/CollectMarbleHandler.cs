using System.Globalization;
using ToyArtEngine.Server.Gameplay;
using ToyGame.Server.Generated;

namespace ToyGame.Server.Rules;

/// <summary>
/// The Rule Handler of <c>CollectMarble</c>: a marble (a Level marble or one a Player dropped) within
/// <see cref="Reach"/> of the Player Character goes into the Player's inventory. The server checks
/// everything itself (the client only names the marble): the marble must still exist and be close
/// enough. It is removed through the Game World's Edit Layer, so it stays gone after a restart, and
/// every Player in the Room hears <c>MarbleCollected</c>.
/// </summary>
public sealed class CollectMarbleHandler : IGameActionHandler<CollectMarbleRequest, CollectMarbleResult>
{
    /// <summary>How far from the Player Character a marble can be collected, in metres.</summary>
    public const double Reach = 1.5;

    /// <summary>The longest Player name a <c>MarbleCollected</c> event carries (its schema limit).</summary>
    private const int MaxPlayerName = 64;

    /// <inheritdoc/>
    public ValueTask<GameActionOutcome<CollectMarbleResult>> HandleAsync(GameActionContext context, CollectMarbleRequest request)
    {
        ArgumentNullException.ThrowIfNull(context);
        ArgumentNullException.ThrowIfNull(request);
        return ValueTask.FromResult(Collect(context.Room, context.Player, request.StableId));
    }

    private static GameActionOutcome<CollectMarbleResult> Collect(IGameRoom room, IRoomPlayer player, string stableId)
    {
        if (!room.Entities.TryGetByStableId(stableId, out var marble) || marble.Prefab != Marbles.Prefab)
        {
            return GameError.From(GameProtocol.CollectMarbleErrors.Gone);
        }

        if (player.CharacterPosition is not { } at || !marble.Placed || at.DistanceTo(marble.Position) > Reach)
        {
            return GameError.From(GameProtocol.CollectMarbleErrors.NotInReach, ("reach", Reach.ToString(CultureInfo.InvariantCulture)));
        }

        if (player.Inventory.Add(Marbles.Item, 1).Added == 0)
        {
            return Marbles.InventoryFull;
        }

        room.Edits.Remove(stableId);
        var total = player.Inventory.Count(Marbles.Item);
        var name = player.DisplayName.Length <= MaxPlayerName ? player.DisplayName : player.DisplayName[..MaxPlayerName];
        room.SendEvent(GameProtocol.MarbleCollected, new MarbleCollectedEvent { PlayerName = name, Total = total });
        return new CollectMarbleResult { ItemId = Marbles.Item, Count = total };
    }
}
