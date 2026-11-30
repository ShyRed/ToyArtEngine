using Microsoft.Extensions.DependencyInjection;

namespace ToyArtEngine.Server.Storage;

/// <summary>Registers the database, the migration runner and every repository (singletons). Called by AddToyArtEngine.</summary>
internal static class StorageServices
{
    /// <summary>Adds the services of this feature.</summary>
    /// <param name="engine">The engine builder.</param>
    public static void Add(ToyArtEngineBuilder engine)
    {
        ArgumentNullException.ThrowIfNull(engine);
        var services = engine.Services;
        services.AddSingleton<SqliteDatabase>();
        services.AddSingleton<MigrationRunner>();
        services.AddSingleton<AccountRepository>();
        services.AddSingleton<RefreshTokenRepository>();
        services.AddSingleton<AccountSettingsRepository>();
        services.AddSingleton<ProjectMemberRepository>();
        services.AddSingleton<AssetRepository>();
        services.AddSingleton<DocumentRepository>();
    }
}
