using Microsoft.Extensions.DependencyInjection;

namespace ToyArtEngine.Server.Admin;

/// <summary>Registers the admin API's services (M17 contract §7, §8). Called by AddToyArtEngine.</summary>
internal static class AdminServices
{
    /// <summary>Adds the admin API's services.</summary>
    /// <param name="services">The application's services.</param>
    /// <returns>The same services, for chaining.</returns>
    public static IServiceCollection AddToyArtAdmin(this IServiceCollection services)
    {
        ArgumentNullException.ThrowIfNull(services);
        return services;
    }
}
