using Microsoft.AspNetCore.Http.Json;
using ToyArtEngine.Server;

namespace Microsoft.Extensions.DependencyInjection;

/// <summary>Registers ToyArtEngine server services in an ASP.NET Core application.</summary>
public static class ToyArtServiceCollectionExtensions
{
    /// <summary>
    /// Adds the ToyArtEngine server services. Call <c>app.MapToyArt()</c> afterwards to map the endpoints.
    /// </summary>
    /// <param name="services">The application's service collection.</param>
    /// <param name="configure">Optional callback that adjusts <see cref="ToyArtOptions"/>.</param>
    /// <returns>The same service collection, for chaining.</returns>
    public static IServiceCollection AddToyArt(this IServiceCollection services, Action<ToyArtOptions>? configure = null)
    {
        ArgumentNullException.ThrowIfNull(services);

        var options = services.AddOptions<ToyArtOptions>();
        if (configure is not null)
        {
            options.Configure(configure);
        }

        // Source-generated JSON metadata keeps minimal-API serialization Native AOT safe.
        services.Configure<JsonOptions>(json =>
            json.SerializerOptions.TypeInfoResolverChain.Insert(0, ToyArtJsonContext.Default));

        return services;
    }
}
