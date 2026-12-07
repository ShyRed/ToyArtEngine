using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Audit;

/// <summary>Registers the audit log's services (M17 contract §9). Called by AddToyArtEngine.</summary>
internal static class AuditServices
{
    /// <summary>
    /// Adds the Audit Log: its repository, the <see cref="AuditLog"/> writer (also registered as the
    /// <see cref="IAuditRecorder"/> the backup and Project Archive features call) and the daily pruning.
    /// </summary>
    /// <param name="services">The application's services.</param>
    /// <returns>The same services, for chaining.</returns>
    public static IServiceCollection AddToyArtAudit(this IServiceCollection services)
    {
        ArgumentNullException.ThrowIfNull(services);
        services.AddSingleton<AuditRepository>();
        services.AddSingleton<AuditLog>();
        services.AddSingleton<IAuditRecorder>(provider => provider.GetRequiredService<AuditLog>());
        services.AddSingleton<AuditPruning>();
        services.AddHostedService(provider => provider.GetRequiredService<AuditPruning>());
        return services;
    }
}
