using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using ToyArtEngine.Server.Admin;
using ToyArtEngine.Server.Audit;

namespace ToyArtEngine.Server.Backups;

/// <summary>Registers scheduled backups and restore (M17 contract §10). Called by AddToyArtEngine.</summary>
internal static class BackupServices
{
    /// <summary>Adds the backup services.</summary>
    /// <param name="services">The application's services.</param>
    /// <returns>The same services, for chaining.</returns>
    public static IServiceCollection AddToyArtBackups(this IServiceCollection services)
    {
        ArgumentNullException.ThrowIfNull(services);
        services.TryAddSingleton(TimeProvider.System);

        // The audit log registers the real recorder first (AddToyArtAudit runs before this method).
        services.TryAddSingleton<IAuditRecorder, NullAuditRecorder>();
        services.AddSingleton<BackupStore>();
        services.AddSingleton<BackupService>();
        services.AddSingleton<IAdminBackupStatus, BackupAdminStatus>();
        services.AddHostedService<BackupScheduler>();
        return services;
    }
}
