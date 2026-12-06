using ToyArtEngine.Server;
using ToyArtEngine.Server.Gameplay;
using ToyGame.Server.Generated;

namespace ToyGame.Server.Rules;

/// <summary>
/// Registers the Game's protocol and rules with the engine: the generated protocol, the items data
/// table and the catalog built from it, the Rule Handlers of the Game Actions and the check of the
/// <c>Bump</c> Entity message. <c>Program.cs</c> calls it; the engine checks every registration at
/// startup (TAE8925: a handler for an unknown tag, a missing or invalid data table, ...).
/// </summary>
public static class ToyGameRules
{
    /// <summary>Adds the Game's protocol, data tables and Rule Handlers.</summary>
    /// <param name="engine">The engine builder from <c>AddToyArtEngine</c>.</param>
    /// <returns>The builder, for chaining.</returns>
    public static ToyArtEngineBuilder AddToyGameRules(this ToyArtEngineBuilder engine) => engine
        .AddGameProtocol(GameProtocol.Instance)
        .AddDataTable(GameProtocol.ItemsTable)
        .AddItemCatalog<ItemCatalog>()
        .AddRoomHooks<ItemTableLoader>()
        .AddGameActionHandler<CollectMarbleRequest, CollectMarbleResult, CollectMarbleHandler>(GameProtocol.CollectMarble)
        .AddGameActionHandler<DropMarbleRequest, DropMarbleResult, DropMarbleHandler>(GameProtocol.DropMarble)
        .AddEntityMessageHandler<BumpMessage, BumpHandler>(GameProtocol.Bump);
}
