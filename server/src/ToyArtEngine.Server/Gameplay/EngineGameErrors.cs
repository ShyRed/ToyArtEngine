using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Gameplay;

/// <summary>
/// The Game errors the engine itself answers with (M10 contract §15.2): a server code plus the
/// String Table key <c>engine.errors.&lt;camelName&gt;</c> (or <c>engine.inventory.*</c>), whose
/// English fallbacks live in the client's engine strings.
/// </summary>
internal static class EngineGameErrors
{
    /// <summary>The Player is in no Room (TAE8919).</summary>
    public static GameError NotInRoom { get; } = new(ToyArtErrorCodes.UnknownGameTag, "engine.errors.notInRoom");

    /// <summary>No handler serves the action's tag (TAE8919).</summary>
    public static GameError UnknownAction { get; } = new(ToyArtErrorCodes.UnknownGameTag, "engine.errors.unknownAction");

    /// <summary>The request payload failed the codec (TAE8920).</summary>
    public static GameError PayloadMalformed { get; } = new(ToyArtErrorCodes.GamePayloadMalformed, "engine.errors.gamePayloadMalformed");

    /// <summary>Rate, cooldown or placed-character check (TAE8921).</summary>
    public static GameError Refused { get; } = new(ToyArtErrorCodes.GameActionRefused, "engine.errors.gameActionRefused");

    /// <summary>The handler ran out of time (TAE8922).</summary>
    public static GameError Timeout { get; } = new(ToyArtErrorCodes.GameActionTimeout, "engine.errors.gameActionTimeout");

    /// <summary>The handler threw (TAE8923).</summary>
    public static GameError Failed { get; } = new(ToyArtErrorCodes.GameActionFailed, "engine.errors.gameActionFailed");

    /// <summary>Too many pending actions (TAE8924).</summary>
    public static GameError TooManyPending { get; } = new(ToyArtErrorCodes.TooManyPendingActions, "engine.errors.tooManyPendingActions");

    /// <summary>A Level change was refused (TAE8932).</summary>
    public static GameError LevelChangeRefused { get; } = new(ToyArtErrorCodes.LevelChangeRefused, "engine.errors.levelChangeRefused");

    /// <summary>An invalid inventory slot (TAE8933).</summary>
    public static GameError InvalidSlot { get; } = new(ToyArtErrorCodes.InventoryInvalidSlot, "engine.inventory.invalidSlot");

    /// <summary>Not enough items (TAE8934).</summary>
    public static GameError NotEnough { get; } = new(ToyArtErrorCodes.InventoryNotEnough, "engine.inventory.notEnough");

    /// <summary>No room in the inventory (TAE8935).</summary>
    public static GameError InventoryFull { get; } = new(ToyArtErrorCodes.InventoryFull, "engine.inventory.full");

    /// <summary>An unknown item (TAE8936).</summary>
    public static GameError UnknownItem { get; } = new(ToyArtErrorCodes.UnknownItem, "engine.errors.unknownItem");

    /// <summary>An edit refused by <c>OpenWorld:EditPermission</c> (TAE8951, M13 §13.2).</summary>
    public static GameError EditNotAllowed { get; } = new(ToyArtErrorCodes.EditNotAllowed, "engine.errors.editNotAllowed");

    /// <summary>An edit beyond the Account's quota (TAE8952).</summary>
    public static GameError EditRateLimited { get; } = new(ToyArtErrorCodes.EditRateLimited, "engine.errors.editRateLimited");

    /// <summary>An edit touching a Chunk that is not Active with Critical Data (TAE8953).</summary>
    public static GameError ChunkNotLoaded { get; } = new(ToyArtErrorCodes.ChunkNotLoaded, "engine.errors.chunkNotLoaded");

    /// <summary>A brush or Kit Piece edit that fails validation (TAE8954).</summary>
    public static GameError InvalidEdit { get; } = new(ToyArtErrorCodes.InvalidEdit, "engine.errors.invalidEdit");

    /// <summary>A Level change in an Open World Room (TAE8958).</summary>
    public static GameError OpenWorldLevelChange { get; } = new(ToyArtErrorCodes.OpenWorldLevelChange, "engine.errors.levelChangeRefused");

    /// <summary>The wire form of <paramref name="error"/> (parameters in name order).</summary>
    /// <param name="error">The error.</param>
    /// <returns>The protocol struct.</returns>
    public static Protocol.GameError ToWire(GameError error)
    {
        ArgumentNullException.ThrowIfNull(error);
        var parameters = (error.Params ?? new Dictionary<string, string>())
            .OrderBy(entry => entry.Key, StringComparer.Ordinal)
            .Select(entry => new Protocol.GameErrorParam { Name = entry.Key, Value = entry.Value })
            .ToArray();
        return new Protocol.GameError { Code = error.Code, Key = error.Key, Params = parameters };
    }
}
