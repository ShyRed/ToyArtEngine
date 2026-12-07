using ToyArtEngine.Server;
using ToyArtEngine.Server.Gameplay;
using ToyGame.Server.Generated;

namespace ToyGame.Server.Rules;

/// <summary>
/// Registers the Game's protocol and rules with the engine. The side-scroller has no Rule Handlers
/// of its own: coins are picked up through the engine's built-in <c>PickUp</c> (checked against
/// the <c>items</c> table) and defeated ladybugs leave through the built-in <c>Defeat</c>; the
/// ladybug nest is a Spawner the engine runs from the Level content. The Game adds the items
/// catalog and the <see cref="LevelCompleteHooks"/> that send <c>LevelComplete</c>.
/// <c>Program.cs</c> calls it; the engine checks every registration at startup (TAE8925).
/// </summary>
public static class ToyGameRules
{
    /// <summary>The configuration key of who may change a Room's Level (<c>ChangeLevel</c>).</summary>
    public const string LevelChangeKey = "ToyArt:Realtime:LevelChange";

    /// <summary>Adds the Game's protocol, data table, item catalog and Room hooks.</summary>
    /// <param name="engine">The engine builder from <c>AddToyArtEngine</c>.</param>
    /// <returns>The builder, for chaining.</returns>
    public static ToyArtEngineBuilder AddToyGameRules(this ToyArtEngineBuilder engine)
    {
        ArgumentNullException.ThrowIfNull(engine);
        // A portal moves the whole Room to the next Level, whoever reaches it first. The engine's
        // default lets only the Room's host change Level; appsettings.json may still set it.
        if (engine.Configuration[LevelChangeKey] is null)
        {
            engine.Services.Configure<ToyArtOptions>(options =>
                options.Realtime.LevelChange = RealtimeOptions.AnyPlayerLevelChange);
        }

        return engine
            .AddGameProtocol(GameProtocol.Instance)
            .AddDataTable(GameProtocol.ItemsTable)
            .AddItemCatalog<ItemCatalog>()
            .AddRoomHooks<ItemTableLoader>()
            .AddRoomHooks<LevelCompleteHooks>();
    }
}
