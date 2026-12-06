using ToyArtEngine.Server.Gameplay.Internal.Kit;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.Gameplay.Internal;

/// <summary>
/// The Gameplay Kit's built-in Game Actions (M16 contract §18.3): <c>PickUp</c>, <c>Defeat</c>,
/// <c>ChooseDialogue</c> (<see cref="DialogueAction"/>), <c>BuildPlace</c> and <c>BuildRemove</c>
/// (<see cref="BuildActions"/>). Each runs its checks in the contract's order on the Room thread and
/// answers the first failure with its §22 error; content is read from the Project, never from client
/// state (invariant 5). None requires a placed Player Character from the engine: the actions that
/// need one answer TAE8967 themselves.
/// </summary>
internal static class KitActions
{
    /// <summary>The engine's checks of the kit actions: any time (the actions check the Character themselves).</summary>
    public static GameActionOptions Options { get; } = new() { RequirePlacedCharacter = false };

    /// <summary>The kit actions of <paramref name="room"/>.</summary>
    /// <param name="room">The Room.</param>
    /// <returns>The entries.</returns>
    public static IEnumerable<GameActionEntry> For(Room room)
    {
        yield return new BuiltInGameAction<PickUpRequest, PickUpResult>(
            EngineActions.PickUp, Options, (context, request) => ValueTask.FromResult(PickUp(room, context, request)));
        yield return new BuiltInGameAction<DefeatRequest, DefeatResult>(
            EngineActions.Defeat, Options, (context, request) => ValueTask.FromResult(Defeat(room, context, request)));
        yield return new BuiltInGameAction<ChooseDialogueRequest, ChooseDialogueResult>(
            EngineActions.ChooseDialogue, Options, (context, request) => DialogueAction.ChooseAsync(room, context, request));
        yield return new BuiltInGameAction<BuildPlaceRequest, BuildPlaceResult>(
            EngineActions.BuildPlace, Options, (context, request) => BuildActions.PlaceAsync(room, context, request));
        yield return new BuiltInGameAction<BuildRemoveRequest, BuildRemoveResult>(
            EngineActions.BuildRemove, Options, (context, request) => BuildActions.RemoveAsync(room, context, request));
    }

    /// <summary>
    /// <c>PickUp</c>: the Entity exists (TAE8966), its content has <c>collectible</c> (TAE8968), the
    /// Character is within <c>collectRadiusM</c> + <c>Gameplay:PickupTolerance</c> (TAE8967) and the
    /// inventory has room (TAE8935); then the collectible is removed, the item added and
    /// <c>ItemPickedUp</c> sent to every member.
    /// </summary>
    private static GameActionOutcome<PickUpResult> PickUp(Room room, GameActionContext context, PickUpRequest request)
    {
        if (!room.Entities.TryGetValue(request.NetId, out var entity) || entity.IsPlayerCharacter)
        {
            return Refuse(room, context, "PickUp", EngineGameErrors.PickupGone, "no such Entity");
        }

        if (room.CollectibleOf(entity) is not { Item.Length: > 0 } collectible)
        {
            return Refuse(room, context, "PickUp", EngineGameErrors.NotCollectible, "no collectible in its content");
        }

        var reach = collectible.CollectRadiusM + room.GameplaySettings.Kit.PickupToleranceM;
        if (!Within(context.Player.CharacterPosition, room.PositionOf(entity), reach))
        {
            return Refuse(room, context, "PickUp", EngineGameErrors.TooFar, "beyond collectRadiusM + Gameplay:PickupTolerance");
        }

        var inventory = context.Player.Inventory;
        if (!inventory.CanAdd(collectible.Item, collectible.Count))
        {
            return Refuse(room, context, "PickUp", EngineGameErrors.InventoryFull.With("item", collectible.Item), "the inventory is full");
        }

        room.RemoveCollectible(entity, collectible);
        inventory.Add(collectible.Item, collectible.Count);
        var picked = new ItemPickedUpEvent { NetId = request.NetId, PlayerId = context.Player.PlayerId, ItemId = collectible.Item, Count = collectible.Count };
        room.SendGameEvent(EngineActions.ItemPickedUp.Tag, EngineActions.ItemPickedUp.Payload.Encode(picked), null);
        return new PickUpResult { ItemId = collectible.Item, Count = collectible.Count };
    }

    /// <summary>
    /// <c>Defeat</c>: the Entity exists (TAE8966) and the caller (or the primary Player of its guest
    /// seat) owns it (TAE8974); then a transient despawn (freeing its Spawner slot) and
    /// <c>Defeated</c> to every member.
    /// </summary>
    private static GameActionOutcome<DefeatResult> Defeat(Room room, GameActionContext context, DefeatRequest request)
    {
        if (!room.Entities.TryGetValue(request.NetId, out var entity) || entity.IsPlayerCharacter)
        {
            return Refuse(room, context, "Defeat", EngineGameErrors.PickupGone, "no such Entity");
        }

        var owner = entity.OwnerPlayerId;
        var isOwner = owner != 0 && (owner == context.Player.PlayerId || owner == context.Player.Primary?.PlayerId);
        if (!isOwner)
        {
            return Refuse(room, context, "Defeat", EngineGameErrors.NotOwner, "the caller does not own it");
        }

        room.DespawnEntity(request.NetId);
        var defeated = new DefeatedEvent { NetId = request.NetId, ByPlayerId = context.Player.PlayerId };
        room.SendGameEvent(EngineActions.Defeated.Tag, EngineActions.Defeated.Payload.Encode(defeated), null);
        return new DefeatResult();
    }

    /// <summary>True when both positions are known and at most <paramref name="range"/> metres apart.</summary>
    /// <param name="from">The first position (a Player Character).</param>
    /// <param name="to">The second position.</param>
    /// <param name="range">The range in metres.</param>
    /// <returns>Whether they are in range.</returns>
    public static bool Within(Vector3d? from, Vector3d? to, double range) =>
        from is { } a && to is { } b && a.DistanceTo(b) <= range;

    /// <summary>Logs a refused kit action (Debug) and answers its error.</summary>
    /// <param name="room">The Room.</param>
    /// <param name="context">The call.</param>
    /// <param name="action">The action name.</param>
    /// <param name="error">The error.</param>
    /// <param name="reason">Why (logs).</param>
    /// <returns>The error.</returns>
    public static GameError Refuse(Room room, GameActionContext context, string action, GameError error, string reason)
    {
        KitLog.ActionRefused(room.Logger, error.Code, room.Id, action, context.Player.PlayerId, reason);
        return error;
    }
}
