using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using ToyArtEngine.Server.Content;

namespace ToyArtEngine.Server.World;

/// <summary>
/// Registers the server's view of the Project content (M10 contract §5.2): the
/// <see cref="ProjectContentReader"/> (also the content data tables load from) and the
/// <see cref="LevelCatalog"/> as <see cref="ILevelCatalog"/>. Called by AddToyArtEngine.
/// </summary>
internal static class WorldServices
{
    /// <summary>Adds the services of this feature.</summary>
    /// <param name="services">The service collection.</param>
    public static void Add(IServiceCollection services)
    {
        ArgumentNullException.ThrowIfNull(services);
        services.TryAddSingleton(provider => new ProjectContentReader(
            provider.GetRequiredService<Projects.IDocumentStore>(),
            provider.GetRequiredService<Projects.ProjectContent>(),
            provider.GetRequiredService<Microsoft.Extensions.Options.IOptions<ToyArtOptions>>(),
            provider.GetRequiredService<Microsoft.Extensions.Hosting.IHostEnvironment>(),
            provider.GetRequiredService<Microsoft.Extensions.Logging.ILoggerFactory>(),
            provider.GetService<Hosting.EmbeddedClientSource>()));
        services.TryAddSingleton<Gameplay.Internal.IContentDocuments>(provider => provider.GetRequiredService<ProjectContentReader>());
        services.TryAddSingleton<ILevelCatalog>(provider => new LevelCatalog(
            provider.GetRequiredService<ProjectContentReader>(), provider.GetRequiredService<Microsoft.Extensions.Logging.ILoggerFactory>()));
    }
}
