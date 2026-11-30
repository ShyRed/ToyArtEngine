using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Documents;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Projects;

/// <summary>Registers the Project Document stores. Called by AddToyArtEngine.</summary>
internal static class ProjectServices
{
    /// <summary>Adds the services of this feature.</summary>
    /// <param name="engine">The engine builder.</param>
    public static void Add(ToyArtEngineBuilder engine)
    {
        ArgumentNullException.ThrowIfNull(engine);
        var services = engine.Services;
        services.TryAddSingleton(TimeProvider.System);
        services.AddSingleton(DocumentLimits.Default);
        services.AddSingleton<ProjectContent>();
        services.AddSingleton<ContentMetrics>();
        services.AddSingleton(CreateDocumentStore);
    }

    /// <summary>Files mode or database mode, from <see cref="ProjectContent"/> (§10.2, §10.3).</summary>
    private static IDocumentStore CreateDocumentStore(IServiceProvider services)
    {
        var project = services.GetRequiredService<ProjectContent>();
        var logger = services.GetRequiredService<ILoggerFactory>().CreateLogger(ToyArtLogCategories.ForCategory("assets"));
        var index = project.ContentRoot is null ? null : new ContentFolderIndex(project.ContentRoot, logger);
        if (project.IsFilesMode)
        {
            return new FileDocumentStore(index!);
        }

        return new DatabaseDocumentStore(
            project.ProjectId,
            services.GetRequiredService<DocumentRepository>(),
            index,
            services.GetRequiredService<TimeProvider>());
    }
}
