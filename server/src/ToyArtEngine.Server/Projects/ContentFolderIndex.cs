using System.Text.Json;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Documents;

namespace ToyArtEngine.Server.Projects;

/// <summary>A document file of the content folder.</summary>
/// <param name="Id">The file's <c>id</c>.</param>
/// <param name="Type">The file's <c>type</c>.</param>
/// <param name="FullPath">Absolute path.</param>
/// <param name="RelativePath">Path relative to the content root, forward slashes (safe to log and answer).</param>
internal sealed record ContentFile(string Id, string Type, string FullPath, string RelativePath);

/// <summary>
/// The id → file index of a Game's content folder (§10.2): every <c>*.json</c> that is a JSON object
/// with a string <c>type</c>, a numeric <c>formatVersion</c> and a string <c>id</c>, excluding the
/// <c>imported/</c>, <c>schemas/</c> and <c>node_modules/</c> folders, <c>assets.manifest.json</c> and
/// <c>*.asset.json</c>. There is no watcher: every lookup rescans the folder and re-reads only files
/// whose time or size changed, so edits made by hand or by git are seen at once. Two files with one
/// id are TAE8810.
/// </summary>
internal sealed class ContentFolderIndex
{
    private static readonly HashSet<string> ExcludedFolders = new(StringComparer.OrdinalIgnoreCase) { "imported", "schemas", "node_modules" };

    private readonly Lock _gate = new();
    private readonly Dictionary<string, ScannedFile> _files = new(StringComparer.Ordinal);
    private readonly ILogger _logger;

    /// <summary>An index over a content folder (which may not exist yet).</summary>
    /// <param name="root">The content root.</param>
    /// <param name="logger">Logs TAE8810.</param>
    public ContentFolderIndex(string root, ILogger logger)
    {
        ArgumentNullException.ThrowIfNull(root);
        Root = Path.GetFullPath(root);
        _logger = logger;
    }

    /// <summary>The absolute content root.</summary>
    public string Root { get; }

    /// <summary>Every indexed document file, sorted by id.</summary>
    /// <exception cref="ToyArtException">TAE8810 when two files declare one id.</exception>
    public IReadOnlyList<ContentFile> List()
    {
        var byId = Refresh();
        foreach (var (id, files) in byId)
        {
            ThrowIfDuplicate(id, files);
        }

        return byId.Values.Select(files => files[0]).OrderBy(file => file.Id, StringComparer.Ordinal).ToArray();
    }

    /// <summary>The file that declares <paramref name="id"/>, or null.</summary>
    /// <param name="id">The Asset ID.</param>
    /// <exception cref="ToyArtException">TAE8810 when two files declare it.</exception>
    public ContentFile? Find(string id)
    {
        if (!Refresh().TryGetValue(id, out var files))
        {
            return null;
        }

        ThrowIfDuplicate(id, files);
        return files[0];
    }

    /// <summary>The absolute path of a content-relative path; never outside <see cref="Root"/>.</summary>
    /// <param name="relativePath">A forward-slash relative path.</param>
    /// <returns>The absolute path.</returns>
    /// <exception cref="InvalidOperationException">The path resolves outside the content root.</exception>
    public string Resolve(string relativePath)
    {
        ArgumentNullException.ThrowIfNull(relativePath);
        var full = Path.GetFullPath(Path.Combine(Root, relativePath.Replace('/', Path.DirectorySeparatorChar)));
        var rootWithSeparator = Root.EndsWith(Path.DirectorySeparatorChar) ? Root : Root + Path.DirectorySeparatorChar;
        if (!full.StartsWith(rootWithSeparator, StringComparison.Ordinal))
        {
            throw new InvalidOperationException($"\"{relativePath}\" resolves outside the content root.");
        }

        return full;
    }

    /// <summary>The content-relative, forward-slash form of an absolute path under the root.</summary>
    /// <param name="fullPath">An absolute path under <see cref="Root"/>.</param>
    /// <returns>The relative path.</returns>
    public string RelativeOf(string fullPath) => Path.GetRelativePath(Root, fullPath).Replace(Path.DirectorySeparatorChar, '/');

    private void ThrowIfDuplicate(string id, List<ContentFile> files)
    {
        if (files.Count < 2)
        {
            return;
        }

        var error = ServerErrors.DuplicateDocumentId(id, files[0].RelativePath, files[1].RelativePath);
        ContentLog.DuplicateDocumentId(_logger, error.Code, id, files[0].RelativePath, files[1].RelativePath);
        throw error;
    }

    /// <summary>Rescans the folder (re-reading changed files only) and groups the files by id.</summary>
    private Dictionary<string, List<ContentFile>> Refresh()
    {
        lock (_gate)
        {
            var seen = new HashSet<string>(StringComparer.Ordinal);
            if (Directory.Exists(Root))
            {
                ScanFolder(Root, seen);
            }

            foreach (var gone in _files.Keys.Where(path => !seen.Contains(path)).ToArray())
            {
                _files.Remove(gone);
            }

            var byId = new Dictionary<string, List<ContentFile>>(StringComparer.Ordinal);
            foreach (var file in _files.Values.Select(scanned => scanned.File).OfType<ContentFile>().OrderBy(file => file.RelativePath, StringComparer.Ordinal))
            {
                if (!byId.TryGetValue(file.Id, out var list))
                {
                    byId[file.Id] = list = [];
                }

                list.Add(file);
            }

            return byId;
        }
    }

    private void ScanFolder(string folder, HashSet<string> seen)
    {
        foreach (var directory in Directory.EnumerateDirectories(folder))
        {
            var name = Path.GetFileName(directory);
            if (!ExcludedFolders.Contains(name) && !name.StartsWith('.'))
            {
                try
                {
                    ScanFolder(directory, seen);
                }
                catch (DirectoryNotFoundException)
                {
                    // Deleted while being scanned: its files are gone too.
                }
            }
        }

        foreach (var path in Directory.EnumerateFiles(folder, "*.json"))
        {
            var name = Path.GetFileName(path);
            if (name.Equals("assets.manifest.json", StringComparison.OrdinalIgnoreCase) || name.EndsWith(".asset.json", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            var scanned = ScanFile(path, _files.GetValueOrDefault(path));
            if (scanned is not null)
            {
                seen.Add(path);
                _files[path] = scanned;
            }
        }
    }

    /// <summary>
    /// The scan of one file: <paramref name="known"/> when its time and size are unchanged, else a
    /// fresh read; null when the file is gone (deleted by a request, git or hand since it was listed).
    /// </summary>
    /// <param name="path">The file.</param>
    /// <param name="known">The previous scan of it, if any.</param>
    /// <returns>The scan, or null for a missing file.</returns>
    internal ScannedFile? ScanFile(string path, ScannedFile? known)
    {
        try
        {
            var info = new FileInfo(path);
            if (!info.Exists)
            {
                return null;
            }

            if (known is not null && known.LastWriteUtc == info.LastWriteTimeUtc && known.Length == info.Length)
            {
                return known;
            }

            return new ScannedFile(info.LastWriteTimeUtc, info.Length, ReadEnvelope(path, info.Length));
        }
        catch (Exception exception) when (exception is FileNotFoundException or DirectoryNotFoundException)
        {
            return null;
        }
    }

    private ContentFile? ReadEnvelope(string path, long length)
    {
        if (length > DocumentLimits.Default.MaxBytes)
        {
            return null;
        }

        try
        {
            using var json = JsonDocument.Parse(File.ReadAllBytes(path));
            var root = json.RootElement;
            if (root.ValueKind == JsonValueKind.Object
                && root.TryGetProperty("type", out var type) && type.ValueKind == JsonValueKind.String
                && root.TryGetProperty("formatVersion", out var version) && version.ValueKind == JsonValueKind.Number
                && root.TryGetProperty("id", out var id) && id.ValueKind == JsonValueKind.String)
            {
                return new ContentFile(id.GetString()!, type.GetString()!, path, RelativeOf(path));
            }
        }
        catch (Exception exception) when (exception is JsonException or IOException or UnauthorizedAccessException or InvalidOperationException)
        {
            // Not a document (or being written right now): it has no id to index.
        }

        return null;
    }

    /// <summary>One scanned file: its time and size when read, and its envelope (null when it is not a document).</summary>
    internal sealed record ScannedFile(DateTime LastWriteUtc, long Length, ContentFile? File);
}
