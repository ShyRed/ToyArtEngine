using ToyArtEngine.Server;
using ToyArtEngine.Server.Gameplay;
using ToyGame.Server.Generated;

namespace ToyGame.Server.Rules;

/// <summary>
/// Registers the Game's protocol and rules with the engine: the generated protocol, the items data
/// table and the catalog built from it, and the Rule Handler of <c>OpenGate</c>. <c>Program.cs</c>
/// calls it; the engine checks every registration at startup (TAE8925: a handler for an unknown
/// tag, a missing or invalid data table, ...).
/// </summary>
/// <remarks>
/// The rest of the garden's rules are the Gameplay Kit's built-ins, registered by the engine itself:
/// <c>PickUp</c> (the key and the flowers, read from the Level and Prefab content), <c>ChooseDialogue</c>
/// (the gardener's dialogue in <c>client/content/dialogues/</c> and its world Flags) and the
/// delegated simulation of the gardener.
/// </remarks>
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
        .AddGameActionHandler<OpenGateRequest, OpenGateResult, OpenGateHandler>(GameProtocol.OpenGate);
}
