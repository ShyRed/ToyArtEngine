using ToyArtEngine.Server;

namespace ToyArtEngine.Testing;

/// <summary>What a <see cref="RoomFixture"/> runs (M16 contract §19.2): the Game's content, the Level and the engine options.</summary>
public sealed class RoomFixtureOptions
{
    /// <summary>The Game's Content Folder (its <c>client/content</c> folder); Levels, Prefabs and Recipes are read from it.</summary>
    public required string ContentRoot { get; init; }

    /// <summary>The Asset ID of the Level every Player joins.</summary>
    public required string Level { get; init; }

    /// <summary>Ticks per second of the manual clock (default 20, like a host).</summary>
    public int TickRateHz { get; init; } = 20;

    /// <summary>
    /// True to persist Game Worlds and Player saves (<c>Persistence:Scope = Level</c>) in a fresh
    /// SQLite database that lives as long as the fixture; false (default) persists nothing.
    /// </summary>
    public bool Persistence { get; init; }

    /// <summary>Changes the engine options after the fixture's defaults (storage, content, tick rate, persistence).</summary>
    public Action<ToyArtOptions>? Configure { get; init; }
}
