using ToyArtEngine.Server;
using ToyArtEngine.Server.Gameplay;
using ToyGame.Server.Generated;

namespace ToyGame.Server.Rules;

/// <summary>
/// Registers the Game's protocol and rules with the engine: the generated protocol, the items data
/// table and the catalog built from it, the buildable Prefabs and their cost, and the Rule Handler
/// of <c>RingBell</c>. <c>Program.cs</c> calls it; the engine checks every registration at startup
/// (TAE8925: a handler for an unknown tag, a missing or invalid data table, ...).
/// </summary>
/// <remarks>
/// Picking up wood is the engine's built-in <c>PickUp</c>: it reads the item and the count from the
/// <c>collectible</c> in the wood Prefab, never from the client. Building is the built-in
/// <c>BuildPlace</c>, <c>BuildRemove</c> and <c>EditKitPiece</c>: the engine checks the edit
/// permission (<c>ToyArt:OpenWorld:EditPermission</c>), the range and the quota, then asks the build
/// rules for the cost. The default rules charge the <c>AddBuildable</c> cost below and refund it on
/// removal; Kit Pieces are free. For other prices (Kit Pieces, terrain brushes, discounts), write an
/// <see cref="IBuildRules"/> and register it with <c>AddBuildRules&lt;TRules&gt;()</c>.
/// </remarks>
public static class ToyGameRules
{
    /// <summary>The item Players build with (a row of <c>client/content/tables/items.table.json</c>).</summary>
    public const string Wood = "wood";

    /// <summary>The crate Prefab and its cost in wood.</summary>
    public static readonly (string Prefab, int Wood) Crate = ("prefab.crate", 2);

    /// <summary>The barrel Prefab and its cost in wood.</summary>
    public static readonly (string Prefab, int Wood) Barrel = ("prefab.barrel", 3);

    /// <summary>Adds the Game's protocol, data tables, buildable Prefabs and Rule Handlers.</summary>
    /// <param name="engine">The engine builder from <c>AddToyArtEngine</c>.</param>
    /// <returns>The builder, for chaining.</returns>
    public static ToyArtEngineBuilder AddToyGameRules(this ToyArtEngineBuilder engine) => engine
        .AddGameProtocol(GameProtocol.Instance)
        .AddDataTable(GameProtocol.ItemsTable)
        .AddItemCatalog<ItemCatalog>()
        .AddRoomHooks<ItemTableLoader>()
        .AddBuildable(Crate.Prefab, (Wood, Crate.Wood))
        .AddBuildable(Barrel.Prefab, (Wood, Barrel.Wood))
        .AddGameActionHandler<RingBellRequest, RingBellResult, RingBellHandler>(GameProtocol.RingBell);
}
