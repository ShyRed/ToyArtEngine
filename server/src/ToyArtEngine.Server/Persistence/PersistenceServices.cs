using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Persistence;

/// <summary>
/// Registers the persistence services (M10 contract §10): the database
/// Game World and Player save stores, the persistence writer and the Room shutdown. Called by
/// AddToyArtEngine. The writer's hosted service is registered by <c>RealtimeServices</c>, before the
/// realtime shutdown, so the host stops it after the Rooms saved (hosted services stop in reverse order).
/// </summary>
internal static class PersistenceServices
{
    /// <summary>Adds the services of this feature.</summary>
    /// <param name="engine">The engine builder.</param>
    public static void Add(ToyArtEngineBuilder engine)
    {
        ArgumentNullException.ThrowIfNull(engine);
        var services = engine.Services;
        services.TryAddSingleton<WorldEntityRepository>();
        services.TryAddSingleton<EditOpRepository>();
        services.TryAddSingleton<ChunkReads>();
        services.TryAddSingleton<PlayerSaveRepository>();
        services.TryAddSingleton<EditChunkRepository>();
        services.TryAddSingleton<GeneratorPinRepository>();
        services.TryAddSingleton<WorldFlagRepository>();
        services.TryAddSingleton<IPersistenceCommitter, PersistenceCommitter>();
        services.TryAddSingleton<PersistenceWriter>();
        services.TryAddSingleton<IPersistenceWriter>(provider => provider.GetRequiredService<PersistenceWriter>());
        services.TryAddSingleton<IWorldStore, DatabaseWorldStore>();
        services.TryAddSingleton<IPlayerSaveStore, DatabasePlayerSaveStore>();
        services.TryAddSingleton<IRoomShutdown, RoomShutdown>();
    }
}
