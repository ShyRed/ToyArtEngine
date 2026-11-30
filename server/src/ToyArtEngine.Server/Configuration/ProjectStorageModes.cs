using Microsoft.Extensions.Hosting;

namespace ToyArtEngine.Server.Configuration;

/// <summary>
/// The two Project stores (§10, ADR 0060) and the rule that picks one when
/// <see cref="ProjectOptions.Storage"/> is null: files mode in Development, database mode otherwise.
/// </summary>
internal static class ProjectStorageModes
{
    /// <summary>Files Mode: documents and uploads live in the Game's content folder.</summary>
    public const string Files = "files";

    /// <summary>Database Mode: SQLite revisions over a read-only base folder.</summary>
    public const string Database = "database";

    /// <summary>The effective mode of a Project.</summary>
    /// <param name="project">The Project options.</param>
    /// <param name="environment">The host environment.</param>
    /// <returns><see cref="Files"/> or <see cref="Database"/> (or the configured value as written when it is neither).</returns>
    public static string Resolve(ProjectOptions project, IHostEnvironment environment)
    {
        ArgumentNullException.ThrowIfNull(project);
        ArgumentNullException.ThrowIfNull(environment);
        return project.Storage ?? (environment.IsDevelopment() ? Files : Database);
    }
}
