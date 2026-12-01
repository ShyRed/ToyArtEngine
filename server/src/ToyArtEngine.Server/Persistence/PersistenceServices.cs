using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Persistence;

/// <summary>
/// Registers the persistence services (M10 contract §10): the Level catalog, the Game World and
/// Player save stores and the Room shutdown. Called by AddToyArtEngine. Until the SQLite stores are
/// wired every registration is the empty one (nothing saved, every Level a code Level).
/// </summary>
internal static class PersistenceServices
{
    /// <summary>Adds the services of this feature.</summary>
    /// <param name="engine">The engine builder.</param>
    public static void Add(ToyArtEngineBuilder engine)
    {
        ArgumentNullException.ThrowIfNull(engine);
        var services = engine.Services;
        services.TryAddSingleton<ILevelCatalog, CodeLevelCatalog>();
        services.TryAddSingleton<IWorldStore, EmptyWorldStore>();
        services.TryAddSingleton<IPlayerSaveStore, EmptyPlayerSaveStore>();
        services.TryAddSingleton<IRoomShutdown, NoRoomShutdown>();
    }
}
