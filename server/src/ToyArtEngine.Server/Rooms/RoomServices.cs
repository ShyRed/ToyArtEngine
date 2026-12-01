using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The services every Room of a manager shares (M10): the Level catalog, the Game World and Player
/// save stores, the Game's registrations and the service provider Rule Handlers are resolved from.
/// Tests pass <see cref="Empty"/> or their own fakes.
/// </summary>
/// <param name="Levels">Reads Levels (spawn points, networked Entities).</param>
/// <param name="Worlds">Loads Game Worlds.</param>
/// <param name="Saves">Loads Player saves.</param>
/// <param name="Gameplay">The Game's protocols, handlers and tables.</param>
/// <param name="Provider">Resolves Rule Handlers, the item catalog and Room hooks.</param>
internal sealed record RoomServices(ILevelCatalog Levels, IWorldStore Worlds, IPlayerSaveStore Saves, GameplayRegistry Gameplay, IServiceProvider Provider)
{
    /// <summary>No Level documents, nothing saved, no Game registrations, an empty provider.</summary>
    public static RoomServices Empty { get; } = new(
        new CodeLevelCatalog(), new EmptyWorldStore(), new EmptyPlayerSaveStore(), new GameplayRegistry(), new ServiceCollection().BuildServiceProvider());

    /// <summary>The services registered in <paramref name="provider"/>.</summary>
    /// <param name="provider">The host's service provider.</param>
    /// <returns>The Room services.</returns>
    public static RoomServices From(IServiceProvider provider) => new(
        provider.GetRequiredService<ILevelCatalog>(),
        provider.GetRequiredService<IWorldStore>(),
        provider.GetRequiredService<IPlayerSaveStore>(),
        provider.GetRequiredService<GameplayRegistry>(),
        provider);
}
