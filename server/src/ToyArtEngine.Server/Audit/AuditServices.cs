using Microsoft.Extensions.DependencyInjection;

namespace ToyArtEngine.Server.Audit;

/// <summary>Registers the audit log's services (M17 contract §9). Called by AddToyArtEngine.</summary>
internal static class AuditServices
{
    /// <summary>Adds the audit log's services.</summary>
    /// <param name="services">The application's services.</param>
    /// <returns>The same services, for chaining.</returns>
    public static IServiceCollection AddToyArtAudit(this IServiceCollection services)
    {
        ArgumentNullException.ThrowIfNull(services);
        return services;
    }
}
