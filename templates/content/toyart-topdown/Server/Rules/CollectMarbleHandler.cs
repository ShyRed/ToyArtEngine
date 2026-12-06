using System.Globalization;
using ToyArtEngine.Server.Diagnostics;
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
/// <param name="catalog">The item catalog, to check that the inventory has room before anything changes.</param>
public sealed class CollectMarbleHandler(IItemCatalog catalog) : IGameActionHandler<CollectMarbleRequest, CollectMarbleResult>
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

    private GameActionOutcome<CollectMarbleResult> Collect(IGameRoom room, IRoomPlayer player, string stableId)
    {
        if (!room.Entities.TryGetByStableId(stableId, out var marble) || marble.Prefab != Marbles.Prefab)
        {
            return GameError.From(GameProtocol.CollectMarbleErrors.Gone);
        }

        if (player.CharacterPosition is not { } at || !marble.Placed || at.DistanceTo(marble.Position) > Reach)
        {
            return GameError.From(GameProtocol.CollectMarbleErrors.NotInReach, ("reach", Reach.ToString(CultureInfo.InvariantCulture)));
        }

        // Check for room first, remove second, give last: a refused remove (TAE8940, the Chunk's op
        // limit) must neither hand out a marble nor leave the inventory changed.
        if (!HasRoomForOne(player.Inventory, Marbles.Item))
        {
            return Marbles.InventoryFull;
        }

        if (!TryRemove(room, stableId))
        {
            return GameError.From(GameProtocol.CollectMarbleErrors.Gone);
        }

        player.Inventory.Add(Marbles.Item, 1);
        var total = player.Inventory.Count(Marbles.Item);
        var name = player.DisplayName.Length <= MaxPlayerName ? player.DisplayName : player.DisplayName[..MaxPlayerName];
        room.SendEvent(GameProtocol.MarbleCollected, new MarbleCollectedEvent { PlayerName = name, Total = total });
        return new CollectMarbleResult { ItemId = Marbles.Item, Count = total };
    }

    /// <summary>True when <see cref="IInventory.Add"/> would take one <paramref name="itemId"/> (same rules, nothing changed).</summary>
    private bool HasRoomForOne(IInventory inventory, string itemId)
    {
        if (!catalog.Exists(itemId))
        {
            return false;
        }

        var maxStack = Math.Max(catalog.MaxStack(itemId), 1);
        return inventory.Slots.Any(slot => slot.IsEmpty || (slot.ItemId == itemId && slot.Count < maxStack));
    }

    /// <summary>Removes the marble through the Edit Layer; false when it is unknown or its Chunk is full.</summary>
    private static bool TryRemove(IGameRoom room, string stableId)
    {
        try
        {
            return room.Edits.Remove(stableId);
        }
        catch (ToyArtException exception) when (exception.Code == ToyArtErrorCodes.EditLayerLimit)
        {
            return false;
        }
    }
}
