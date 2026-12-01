using ToyArtEngine.Server.Gameplay;

namespace ToyGame.Server.Rules;

/// <summary>The names the marble rules share with the content and the client.</summary>
public static class Marbles
{
    /// <summary>The marble's Prefab (<c>client/content/prefabs/marble.prefab.json</c>).</summary>
    public const string Prefab = "prefab.marble";

    /// <summary>The marble's item id (a row of <c>client/content/tables/items.table.json</c>).</summary>
    public const string Item = "marble";

    /// <summary>The engine's "inventory full" error (TAE8935), when a Player has no room for a marble.</summary>
    public static GameError InventoryFull { get; } = new("TAE8935", "engine.inventory.full");
}
