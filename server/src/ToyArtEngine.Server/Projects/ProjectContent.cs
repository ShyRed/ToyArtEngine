using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Projects;

/// <summary>
/// The server's one Project (§10.1, ADR 0060): its id, its storage mode and its content folder,
/// resolved once from <c>ToyArt:Project</c> and the host environment.
/// </summary>
internal sealed class ProjectContent
{
    /// <summary>The <c>ToyArt:Project:Storage</c> value of files mode.</summary>
    public const string FilesMode = "files";

    /// <summary>The <c>ToyArt:Project:Storage</c> value of database mode.</summary>
    public const string DatabaseMode = "database";

    /// <summary>Resolves the Project settings: storage null = files in Development, database otherwise.</summary>
    /// <param name="options">The engine options.</param>
    /// <param name="environment">The host environment (content root, Development).</param>
    /// <exception cref="ToyArtException">TAE8503 when files mode has no content folder.</exception>
    public ProjectContent(IOptions<ToyArtOptions> options, IHostEnvironment environment)
    {
        ArgumentNullException.ThrowIfNull(options);
        ArgumentNullException.ThrowIfNull(environment);
        var project = options.Value.Project;
        ProjectId = project.Id;
        Mode = project.Storage ?? (environment.IsDevelopment() ? FilesMode : DatabaseMode);
        ContentRoot = project.ContentRoot is null
            ? null
            : Path.GetFullPath(Path.Combine(environment.ContentRootPath, project.ContentRoot));
        if (IsFilesMode && ContentRoot is null)
        {
            throw ServerErrors.InvalidServerOptions(["- Project:ContentRoot: files mode needs the Game's content folder"]);
        }
    }

    /// <summary>The Project id every <c>/api/projects/{projectId}</c> route must name.</summary>
    public string ProjectId { get; }

    /// <summary><see cref="FilesMode"/> or <see cref="DatabaseMode"/>.</summary>
    public string Mode { get; }

    /// <summary>True in files mode: documents and uploads are written into <see cref="ContentRoot"/>.</summary>
    public bool IsFilesMode => Mode == FilesMode;

    /// <summary>The absolute content folder (read/write in files mode, read-only base in database mode), or null.</summary>
    public string? ContentRoot { get; }
}
