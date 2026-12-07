using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace ToyArtEngine.Server.Admin;

/// <summary>Registers the admin API's services (M17 contract §7, §8). Called by AddToyArtEngine.</summary>
internal static class AdminServices
{
    /// <summary>
    /// Adds the Admin API Key scheme and its throttle, the admin port matcher policy, the start time,
    /// the metrics listener and the hosted service that starts them.
    /// </summary>
    /// <param name="services">The application's services.</param>
    /// <returns>The same services, for chaining.</returns>
    public static IServiceCollection AddToyArtAdmin(this IServiceCollection services)
    {
        ArgumentNullException.ThrowIfNull(services);
        services.AddSingleton<AdminApiKeys>();
        services.AddSingleton<AdminKeyThrottle>();
        services.AddAuthentication()
            .AddScheme<AuthenticationSchemeOptions, AdminApiKeyHandler>(AdminApiKeyHandler.SchemeName, null);
        services.TryAddEnumerable(ServiceDescriptor.Singleton<MatcherPolicy, AdminPortMatcherPolicy>());
        services.AddSingleton<ServerUptime>();
        services.AddSingleton(provider => new MetricsText(
            provider.GetRequiredService<Diagnostics.ToyArtMetrics>(), provider.GetRequiredService<ServerUptime>()));
        services.AddHostedService<AdminStartup>();
        return services;
    }
}
