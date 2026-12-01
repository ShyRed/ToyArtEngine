using System.Globalization;

namespace ToyArtEngine.Server.Diagnostics;

/// <summary>
/// Gameplay errors (M10 contract §15.2): Hello during shutdown, unreadable Levels, Game Actions,
/// startup validation, ownership, Entity messages, Level changes and inventories. Most travel as the
/// <c>code</c> of a <c>GameActionResult</c>, <c>OwnershipChanged</c> or <c>Refused</c> and in the
/// server log; Game errors carry the String Table key <c>engine.errors.&lt;camelName&gt;</c>.
/// </summary>
internal static partial class ServerErrors
{
    /// <summary>TAE8917: the server is shutting down.</summary>
    public static ToyArtException ShuttingDown() => new(
        ToyArtErrorCodes.ShuttingDown,
        "Server shutting down",
        "The server is shutting down and accepts no new realtime connections.",
        "On SIGTERM the server saves every Room and closes; new Players would be cut off at once (SRV-25).",
        "Reconnect after the restart; the client does so with backoff.");

    /// <summary>TAE8918: a Level or Prefab document the server cannot read.</summary>
    public static ToyArtException LevelUnreadable(string assetId, string problem) => new(
        ToyArtErrorCodes.LevelUnreadable,
        "Level unreadable",
        $"The document {assetId} could not be read for the server ({problem}); the Room runs it as a code Level.",
        "The server reads Level and Prefab documents to place Players and bind networked Entities (NET-27).",
        "Fix the document (deno task assets:check), or keep networked Entities at the Level entry or a Prefab root.");

    /// <summary>TAE8919: a Game Action tag no handler serves, or the Player is in no Room.</summary>
    public static ToyArtException UnknownGameTag(int tag, string reason) => new(
        ToyArtErrorCodes.UnknownGameTag,
        "Unknown Game Action",
        string.Create(CultureInfo.InvariantCulture, $"The Game Action with tag {tag} was refused: {reason}."),
        "Game Actions run in the caller's Room and need a registered Rule Handler for their tag.",
        "Join a Room first, and register a handler with AddGameActionHandler for every action the client calls.");

    /// <summary>TAE8920: a Game payload that fails its codec.</summary>
    public static ToyArtException GamePayloadMalformed(string item, string problem) => new(
        ToyArtErrorCodes.GamePayloadMalformed,
        "Game payload malformed",
        $"The payload of {item} was rejected: {problem}.",
        "Game payloads are decoded with the generated codec and the schema's limits before any handler sees them (SEC-03).",
        "Send payloads produced by the Game's generated code of the same schema.");

    /// <summary>TAE8921: the engine's checks refused a Game Action.</summary>
    public static ToyArtException GameActionRefused(string action, string reason) => new(
        ToyArtErrorCodes.GameActionRefused,
        "Game Action refused",
        $"The Game Action {action} was refused: {reason}.",
        "The engine checks rate, cooldown and a placed Player Character before a Rule Handler runs (SEC-08).",
        "Call the action less often, or wait until the Player Character is placed.");

    /// <summary>TAE8922: a Rule Handler ran out of time.</summary>
    public static ToyArtException GameActionTimeout(string action, TimeSpan timeout) => new(
        ToyArtErrorCodes.GameActionTimeout,
        "Game Action timed out",
        string.Create(CultureInfo.InvariantCulture, $"The Rule Handler of {action} did not finish within {timeout.TotalSeconds} s; a later completion is ignored."),
        "Rule Handlers run on the Room thread; one that never completes would hold the caller's request open.",
        "Keep handlers short, or raise ToyArt:Realtime:GameActionTimeout.");

    /// <summary>TAE8923: a Rule Handler threw, or touched Room state off the Room thread.</summary>
    public static ToyArtException GameActionFailed(string action, string problem) => new(
        ToyArtErrorCodes.GameActionFailed,
        "Game Action failed",
        $"The Rule Handler of {action} failed: {problem}.",
        "A thrown exception, or Room state touched after ConfigureAwait(false), is a bug in the handler (ADR 0073).",
        "Fix the handler; never use ConfigureAwait(false) before touching the Room.");

    /// <summary>TAE8924: too many Game Actions of one Player are running.</summary>
    public static ToyArtException TooManyPendingActions(int limit) => new(
        ToyArtErrorCodes.TooManyPendingActions,
        "Too many pending Game Actions",
        string.Create(CultureInfo.InvariantCulture, $"The Player already has {limit} Game Actions running."),
        "A per-Player limit keeps one client from queuing unbounded work on the Room thread.",
        "Wait for results before calling again, or raise ToyArt:Realtime:MaxPendingActionsPerPlayer.");

    /// <summary>TAE8925: the Game's registrations are invalid (startup).</summary>
    public static ToyArtException GameSetupInvalid(IEnumerable<string> problems) => new(
        ToyArtErrorCodes.GameSetupInvalid,
        "Game setup invalid",
        "The Game's protocol registrations are invalid:\n" + string.Join("\n", problems),
        "Startup checks every tag, handler and data table once, so a broken setup never reaches a Player.",
        "Fix every listed registration in Program.cs, the Game schema or content/tables/.");

    /// <summary>TAE8926: the Entity cannot be owned by request.</summary>
    public static ToyArtException NotTransferable(uint netId) => new(
        ToyArtErrorCodes.NotTransferable,
        "Entity not transferable",
        string.Create(CultureInfo.InvariantCulture, $"Net Id {netId} is unknown, a Player Character or not transferable."),
        "Only networked Entities with transferable: true may be requested (NET-09).",
        "Set networked.transferable on the Entity, or do not request it.");

    /// <summary>TAE8927: another Player holds the Entity.</summary>
    public static ToyArtException OwnershipHeld(uint netId, int holder) => new(
        ToyArtErrorCodes.OwnershipHeld,
        "Entity held by another Player",
        string.Create(CultureInfo.InvariantCulture, $"Net Id {netId} is held by Player {holder}."),
        "A held Entity stays with its holder until released, idle or the holder leaves; the first request in a Tick wins.",
        "Wait until the holder releases it.");

    /// <summary>TAE8928: the requester is too far away or unplaced.</summary>
    public static ToyArtException OwnershipTooFar(uint netId, double maxDistance) => new(
        ToyArtErrorCodes.OwnershipTooFar,
        "Entity too far away",
        string.Create(CultureInfo.InvariantCulture, $"The Player Character is unplaced or more than {maxDistance} m from Net Id {netId}."),
        "Ownership requests are checked against the requester's Player Character position (SEC-07).",
        "Move closer before requesting, or raise ToyArt:Realtime:MaxOwnershipDistance.");

    /// <summary>TAE8929: the Entity changed owner too recently.</summary>
    public static ToyArtException OwnershipCooldown(uint netId) => new(
        ToyArtErrorCodes.OwnershipCooldown,
        "Ownership cooldown",
        string.Create(CultureInfo.InvariantCulture, $"Net Id {netId} changed owner less than the ownership cooldown ago."),
        "A short cooldown keeps two Players from passing an Entity back and forth every Tick.",
        "Retry after Realtime:OwnershipCooldown.");

    /// <summary>TAE8930: a release by a Player that does not own the Entity.</summary>
    public static ToyArtException ReleaseNotOwner(uint netId) => new(
        ToyArtErrorCodes.ReleaseNotOwner,
        "Release by a non-Owner",
        string.Create(CultureInfo.InvariantCulture, $"Net Id {netId} is not owned by the releasing Player."),
        "Only the Owner can give an Entity back.",
        "Release only Entities this client owns (ownershipOf(world, entity) === \"local\").");

    /// <summary>TAE8931: an Entity message was dropped.</summary>
    public static ToyArtException EntityMessageDropped(uint netId, string reason) => new(
        ToyArtErrorCodes.EntityMessageDropped,
        "Entity message dropped",
        string.Create(CultureInfo.InvariantCulture, $"An Entity message to Net Id {netId} was dropped: {reason}."),
        "Entity messages go to the Entity's connected Owner; unknown Entities, dormant ones and refused messages are dropped.",
        "Send messages only to replicated Entities; a handler's Drop verdict is intended.");

    /// <summary>TAE8932: a Level change was refused.</summary>
    public static ToyArtException LevelChangeRefused(string level, string reason) => new(
        ToyArtErrorCodes.LevelChangeRefused,
        "Level change refused",
        $"The change to Level \"{level}\" was refused: {reason}.",
        "Realtime:LevelChange decides who may change Level; one change runs at a time; keys follow the Level key pattern.",
        "Change Level as the host (or allow AnyPlayer), wait for the running change, and use a valid Level key.");

    /// <summary>TAE8933: an inventory slot outside the inventory.</summary>
    public static ToyArtException InventoryInvalidSlot(int slot, int slots) => new(
        ToyArtErrorCodes.InventoryInvalidSlot,
        "Invalid inventory slot",
        string.Create(CultureInfo.InvariantCulture, $"Slot {slot} is not in 0..{slots - 1}."),
        "An inventory has ToyArt:Inventory:Slots slots.",
        "Use a slot index of the inventory.");

    /// <summary>TAE8934: fewer items than asked for.</summary>
    public static ToyArtException InventoryNotEnough(string itemId, int wanted, int held) => new(
        ToyArtErrorCodes.InventoryNotEnough,
        "Not enough items",
        string.Create(CultureInfo.InvariantCulture, $"{wanted} of \"{itemId}\" were asked for; {held} are there."),
        "Inventory removals are all or nothing.",
        "Ask for at most the count the inventory shows.");

    /// <summary>TAE8935: no room for a move or split.</summary>
    public static ToyArtException InventoryFull(string itemId) => new(
        ToyArtErrorCodes.InventoryFull,
        "Inventory full",
        $"There is no room for \"{itemId}\".",
        "A move or split needs a free slot or a stack with room.",
        "Free a slot first.");

    /// <summary>TAE8936: an item the item catalog does not know.</summary>
    public static ToyArtException UnknownItem(string itemId) => new(
        ToyArtErrorCodes.UnknownItem,
        "Unknown item",
        $"The item \"{itemId}\" is not in the item catalog.",
        "Inventories only hold items the Game's IItemCatalog knows.",
        "Add the item to the catalog (AddItemCatalog), or fix the id.");

    /// <summary>TAE8941: members still loading at the ready timeout.</summary>
    public static ToyArtException LevelReadyTimeout(string level, IEnumerable<int> playerIds) => new(
        ToyArtErrorCodes.LevelReadyTimeout,
        "Level ready timeout",
        $"Play started on Level \"{level}\" while Players {string.Join(", ", playerIds.Select(id => id.ToString(CultureInfo.InvariantCulture)))} were still loading.",
        "A Level change waits at most Realtime:LevelReadyTimeout for every member; late members start when they report.",
        "Nothing to do for one slow client; lower or raise the timeout for the Game.");
}
