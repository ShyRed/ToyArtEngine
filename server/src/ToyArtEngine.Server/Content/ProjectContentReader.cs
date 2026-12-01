using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Client;
using ToyArtEngine.Server.Hosting;
using ToyArtEngine.Server.Projects;

namespace ToyArtEngine.Server.Content;

/// <summary>One content document as the server reads it: its text and a revision that changes when the text does.</summary>
/// <param name="Text">The document's JSON text.</param>
/// <param name="Revision">An opaque revision (the store's Revision, or the manifest hash).</param>
internal sealed record ContentDocument(string Text, string Revision);

/// <summary>Reads Project content documents by Asset ID (the seam the Level catalog reads through; tests use an in-memory source).</summary>
internal interface IContentSource
{
    /// <summary>Reads the document <paramref name="assetId"/>.</summary>
    /// <param name="assetId">The Asset ID.</param>
    /// <param name="document">The document when found.</param>
    /// <returns>False when no source has it.</returns>
    bool TryRead(string assetId, [System.Diagnostics.CodeAnalysis.NotNullWhen(true)] out ContentDocument? document);
}

/// <summary>
/// Reads Level, Prefab and table documents for the server (M10 contract §5.2): (1) the Project
/// document store (files mode: the Content Folder; database mode: the latest Revision) when it has
/// the Asset; (2) else the served client's <c>content/assets.manifest.json</c> and the file it names
/// (the embedded or configured client), then the manifest of <c>Project:ContentRoot</c>; (3) else not
/// found. Reads block the calling thread (a connection task or a load task, never a Room thread).
/// </summary>
internal sealed class ProjectContentReader : IContentSource, Gameplay.Internal.IContentDocuments
{
    /// <summary>The manifest's path inside the served client.</summary>
    public const string ClientManifestPath = "content/assets.manifest.json";

    /// <summary>The manifest's file name inside a Content Folder.</summary>
    public const string ManifestFileName = "assets.manifest.json";

    private readonly IDocumentStore? _store;
    private readonly IFileProvider? _client;
    private readonly string? _contentRoot;
    private readonly ILogger _logger;

    /// <summary>The DI constructor.</summary>
    /// <param name="store">The Project document store.</param>
    /// <param name="project">The Project settings (content root).</param>
    /// <param name="options">The engine options (client folder).</param>
    /// <param name="environment">The host environment.</param>
    /// <param name="loggers">The logger factory.</param>
    /// <param name="embedded">The embedded client, when the host registered one.</param>
    public ProjectContentReader(
        IDocumentStore store, ProjectContent project, IOptions<ToyArtOptions> options, IHostEnvironment environment, ILoggerFactory loggers, EmbeddedClientSource? embedded = null)
        : this(store, ClientFileProviders.Resolve(options.Value, environment, embedded), project.ContentRoot, loggers.CreateLogger(Diagnostics.ToyArtLogCategories.Rooms))
    {
    }

    /// <summary>A reader over explicit sources (tests).</summary>
    /// <param name="store">The document store, or null.</param>
    /// <param name="client">The served client's files, or null.</param>
    /// <param name="contentRoot">The absolute Content Folder, or null.</param>
    /// <param name="logger">Where read failures are logged.</param>
    public ProjectContentReader(IDocumentStore? store, IFileProvider? client, string? contentRoot, ILogger logger)
    {
        ArgumentNullException.ThrowIfNull(logger);
        _store = store;
        _client = client;
        _contentRoot = contentRoot;
        _logger = logger;
    }

    /// <summary>Reads the document's JSON text (the contract's form of <see cref="TryRead(string, out ContentDocument?)"/>).</summary>
    /// <param name="assetId">The Asset ID.</param>
    /// <param name="json">The text when found.</param>
    /// <returns>False when not found.</returns>
    public bool TryRead(string assetId, [System.Diagnostics.CodeAnalysis.NotNullWhen(true)] out string? json)
    {
        json = TryRead(assetId, out ContentDocument? document) ? document.Text : null;
        return json is not null;
    }

    /// <inheritdoc/>
    public bool TryRead(string assetId, [System.Diagnostics.CodeAnalysis.NotNullWhen(true)] out ContentDocument? document)
    {
        ArgumentNullException.ThrowIfNull(assetId);
        document = FromStore(assetId) ?? FromManifest(assetId, _client, ClientManifestPath, "content/") ?? FromContentRoot(assetId);
        return document is not null;
    }

    private ContentDocument? FromStore(string assetId)
    {
        if (_store is null || !DocumentIds.IsDocumentId(assetId))
        {
            return null;
        }

        try
        {
            var stored = _store.GetAsync(assetId, CancellationToken.None).AsTask().GetAwaiter().GetResult();
            return stored is null ? null : new ContentDocument(stored.Text, "store:" + stored.Revision);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or InvalidOperationException or System.Data.Common.DbException)
        {
            Rooms.AuthorityLog.ContentReadFailed(_logger, assetId, "the document store", exception.Message);
            return null;
        }
    }

    private ContentDocument? FromContentRoot(string assetId)
    {
        if (_contentRoot is null || !Directory.Exists(_contentRoot))
        {
            return null;
        }

        using var provider = new PhysicalFileProvider(_contentRoot, Microsoft.Extensions.FileProviders.Physical.ExclusionFilters.Sensitive);
        return FromManifest(assetId, provider, ManifestFileName, "");
    }

    /// <summary>The file a manifest names for <paramref name="assetId"/>, or null.</summary>
    private ContentDocument? FromManifest(string assetId, IFileProvider? files, string manifestPath, string filePrefix)
    {
        if (files is null || ReadFile(files, manifestPath) is not { } manifestBytes)
        {
            return null;
        }

        string? file;
        string? hash;
        try
        {
            using var manifest = JsonDocument.Parse(manifestBytes);
            if (!manifest.RootElement.TryGetProperty("assets", out var assets) || assets.ValueKind != JsonValueKind.Object
                || !assets.TryGetProperty(assetId, out var entry) || entry.ValueKind != JsonValueKind.Object)
            {
                return null;
            }

            file = entry.TryGetProperty("file", out var fileValue) && fileValue.ValueKind == JsonValueKind.String ? fileValue.GetString() : null;
            hash = entry.TryGetProperty("hash", out var hashValue) && hashValue.ValueKind == JsonValueKind.String ? hashValue.GetString() : null;
        }
        catch (JsonException exception)
        {
            Rooms.AuthorityLog.ContentReadFailed(_logger, assetId, manifestPath, exception.Message);
            return null;
        }

        if (file is null || !IsSafeRelativePath(file) || ReadFile(files, filePrefix + file) is not { } bytes)
        {
            return null;
        }

        return new ContentDocument(Encoding.UTF8.GetString(bytes), "file:" + (hash ?? Convert.ToHexStringLower(SHA256.HashData(bytes))));
    }

    private static byte[]? ReadFile(IFileProvider files, string path)
    {
        var info = files.GetFileInfo(path);
        if (!info.Exists || info.IsDirectory)
        {
            return null;
        }

        try
        {
            using var stream = info.CreateReadStream();
            using var buffer = new MemoryStream();
            stream.CopyTo(buffer);
            return buffer.ToArray();
        }
        catch (IOException)
        {
            return null;
        }
    }

    /// <summary>A manifest path stays inside its folder: relative, forward slashes, no <c>..</c> segment.</summary>
    private static bool IsSafeRelativePath(string path) =>
        path.Length > 0
        && !path.StartsWith('/')
        && !path.Contains('\\', StringComparison.Ordinal)
        && !path.Contains(':', StringComparison.Ordinal)
        && path.Split('/').All(segment => segment.Length > 0 && segment != "." && segment != "..");
}
