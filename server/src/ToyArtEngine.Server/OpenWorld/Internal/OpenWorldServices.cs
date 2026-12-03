using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace ToyArtEngine.Server.OpenWorld.Internal;

/// <summary>Registers the Open World services (M13 §11.4): <see cref="IOpenWorlds"/>. Called by AddToyArtEngine.</summary>
internal static class OpenWorldServices
{
    /// <summary>Adds the services of this feature.</summary>
    /// <param name="services">The service collection.</param>
    public static void Add(IServiceCollection services)
    {
        ArgumentNullException.ThrowIfNull(services);
        services.TryAddSingleton<OpenWorldUpgrades>(); // Stream B (§14.3).
        services.TryAddSingleton<IOpenWorlds, OpenWorlds>();
    }
}
