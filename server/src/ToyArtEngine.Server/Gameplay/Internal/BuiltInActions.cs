using ToyArtEngine.Server.Configuration;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.Gameplay.Internal;

/// <summary>
/// The engine's built-in Game Actions (M10 contract §8.6, engine tags 100–199): <c>ChangeLevel</c>,
/// <c>SaveNow</c>, <c>InventoryMove</c> and <c>InventoryDiscard</c>. They run through the same
/// dispatch, checks and results as a Game's Rule Handlers.
/// </summary>
internal static class BuiltInActions
{
    /// <summary>The cooldown of <c>SaveNow</c> per Player (TUNED).</summary>
    public static readonly TimeSpan SaveNowCooldown = TimeSpan.FromSeconds(5);

    /// <summary>The Game error of a failed <c>SaveNow</c> write (TAE8937).</summary>
    public static GameError SaveFailed { get; } = new(ToyArtErrorCodes.PersistenceWriteFailed, "engine.errors.persistenceWriteFailed");

    /// <summary>The built-ins of <paramref name="room"/>.</summary>
    /// <param name="room">The Room.</param>
    /// <returns>The entries.</returns>
    public static IEnumerable<GameActionEntry> For(Room room)
    {
        var anyTime = new GameActionOptions { RequirePlacedCharacter = false };
        yield return new BuiltInGameAction<ChangeLevelRequest, ChangeLevelResult>(
            EngineActions.ChangeLevel, anyTime, (context, request) => ChangeLevelAsync(room, context, request));
        yield return new BuiltInGameAction<SaveNowRequest, SaveNowResult>(
            EngineActions.SaveNow, new GameActionOptions { RequirePlacedCharacter = false, Cooldown = SaveNowCooldown }, (context, _) => SaveNowAsync(room, context));
        yield return new BuiltInGameAction<InventoryMoveRequest, InventoryMoveResult>(
            EngineActions.InventoryMove, anyTime, (context, request) => Answer(context.Player.Inventory.Move(request.FromSlot, request.ToSlot, request.Count), new InventoryMoveResult()));
        yield return new BuiltInGameAction<InventoryDiscardRequest, InventoryDiscardResult>(
            EngineActions.InventoryDiscard, anyTime, (context, request) => Answer(context.Player.Inventory.RemoveAt(request.Slot, request.Count), new InventoryDiscardResult()));
    }

    /// <summary>
    /// <c>ChangeLevel</c> (§11.1): allowed for the host under <c>Realtime:LevelChange = Host</c>, for
    /// everyone under <c>AnyPlayer</c>, for nobody under <c>ServerOnly</c> (TAE8932); answers once the
    /// new Level is loaded on the server.
    /// </summary>
    private static async ValueTask<GameActionOutcome<ChangeLevelResult>> ChangeLevelAsync(Room room, GameActionContext context, ChangeLevelRequest request)
    {
        var refusal = room.GameplaySettings.LevelChange switch
        {
            LevelChangePolicy.ServerOnly => "serverOnly",
            LevelChangePolicy.Host when room.CurrentHostPlayerId() != context.Player.PlayerId => "notHost",
            _ => null,
        };
        if (refusal is not null)
        {
            return EngineGameErrors.LevelChangeRefused.With("reason", refusal);
        }

        if (room.TryStartLevelChange(request.Level, request.Reason, out var loaded) is { } refused)
        {
            return refused;
        }

        await loaded.ConfigureAwait(true);
        return new ChangeLevelResult();
    }

    /// <summary>
    /// <c>SaveNow</c>: queues this Player's save and the Game World's dirty state, answers after the
    /// writer committed and sends <c>Saved</c> to the Player. With nothing to save it answers at once.
    /// </summary>
    private static async ValueTask<GameActionOutcome<SaveNowResult>> SaveNowAsync(Room room, GameActionContext context)
    {
        var ticket = room.QueueSaveNow(context.Player.PlayerId);
        if (ticket is null)
        {
            return new SaveNowResult { SavedAtMs = context.ServerTimeMs };
        }

        long savedAtMs;
        try
        {
            savedAtMs = await ticket.Committed.ConfigureAwait(true);
        }
        catch (InvalidOperationException)
        {
            return SaveFailed;
        }

        context.Room.SendEvent(EngineActions.Saved, new SavedEvent { SavedAtMs = savedAtMs }, context.Player);
        return new SaveNowResult { SavedAtMs = savedAtMs };
    }

    private static ValueTask<GameActionOutcome<TResult>> Answer<TResult>(GameError? error, TResult result) =>
        ValueTask.FromResult(error is null ? GameActionOutcome<TResult>.Success(result) : GameActionOutcome<TResult>.Failure(error));
}
