using System.IO.Compression;
using ToyArtEngine.Server.Assets;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.Projects.Archive;

/// <summary>
/// The entries of a Project Archive sorted into its four forms (M17 contract §11.1). Any other name
/// is a problem: no <c>..</c>, no absolute path, no nested folder and no extra file can pass, because a
/// document name must be an Asset ID and a blob name a SHA-256.
/// </summary>
/// <param name="Manifest"><c>toyart-project.json</c>, or null.</param>
/// <param name="Assets"><c>assets.json</c>, or null.</param>
/// <param name="Documents">Document entries by Asset ID.</param>
/// <param name="Blobs">Blob entries by SHA-256.</param>
internal sealed record ArchiveLayout(
    ZipArchiveEntry? Manifest,
    ZipArchiveEntry? Assets,
    IReadOnlyDictionary<string, ZipArchiveEntry> Documents,
    IReadOnlyDictionary<string, ZipArchiveEntry> Blobs)
{
    /// <summary>Sorts the entries of <paramref name="zip"/>; adds one problem per entry that has no allowed name.</summary>
    /// <param name="zip">The archive.</param>
    /// <param name="problems">Receives the problems (path = entry name).</param>
    /// <returns>The layout (only meaningful when no problem was added).</returns>
    public static ArchiveLayout Read(ZipArchive zip, List<ToyArtProblemItem> problems)
    {
        ArgumentNullException.ThrowIfNull(zip);
        ArgumentNullException.ThrowIfNull(problems);
        ZipArchiveEntry? manifest = null;
        ZipArchiveEntry? assets = null;
        var documents = new Dictionary<string, ZipArchiveEntry>(StringComparer.Ordinal);
        var blobs = new Dictionary<string, ZipArchiveEntry>(StringComparer.Ordinal);
        var names = new HashSet<string>(StringComparer.Ordinal);
        foreach (var entry in zip.Entries)
        {
            var name = entry.FullName;
            if (!names.Add(name))
            {
                problems.Add(new ToyArtProblemItem(name, "appears more than once"));
                continue;
            }

            if (name is ProjectArchiveFormat.DocumentsFolder or ProjectArchiveFormat.BlobsFolder && entry.Length == 0)
            {
                continue; // A folder entry some zip tools add.
            }

            if (name == ProjectArchiveFormat.ManifestEntry)
            {
                manifest = entry;
            }
            else if (name == ProjectArchiveFormat.AssetsEntry)
            {
                assets = entry;
            }
            else if (DocumentIdOf(name) is { } assetId)
            {
                documents[assetId] = entry;
            }
            else if (BlobHashOf(name) is { } sha256)
            {
                blobs[sha256] = entry;
            }
            else
            {
                problems.Add(new ToyArtProblemItem(name, "is not an entry of a Project Archive (toyart-project.json, documents/<assetId>.json, assets.json, blobs/<sha256>)"));
            }
        }

        return new ArchiveLayout(manifest, assets, documents, blobs);
    }

    private static string? DocumentIdOf(string name)
    {
        if (!name.StartsWith(ProjectArchiveFormat.DocumentsFolder, StringComparison.Ordinal)
            || !name.EndsWith(ProjectArchiveFormat.DocumentSuffix, StringComparison.Ordinal))
        {
            return null;
        }

        var id = name[ProjectArchiveFormat.DocumentsFolder.Length..^ProjectArchiveFormat.DocumentSuffix.Length];
        return DocumentIds.IsAssetId(id) ? id : null;
    }

    private static string? BlobHashOf(string name)
    {
        if (!name.StartsWith(ProjectArchiveFormat.BlobsFolder, StringComparison.Ordinal))
        {
            return null;
        }

        var hash = name[ProjectArchiveFormat.BlobsFolder.Length..];
        return BlobStore.IsSha256Hex(hash) ? hash : null;
    }
}
