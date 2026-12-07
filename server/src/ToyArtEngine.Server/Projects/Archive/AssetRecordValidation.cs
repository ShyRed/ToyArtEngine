using System.Globalization;
using ToyArtEngine.Server.Assets;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.Projects.Archive;

/// <summary>
/// The checks of the records in <c>assets.json</c> (M17 contract §11.3): an upload Asset ID with its
/// kind's prefix, a valid file name and media type, a SHA-256, and a blob of that hash and size in the
/// archive or already in the target blob store. Problem paths are <c>assets.json</c>; messages name the record.
/// </summary>
internal static class AssetRecordValidation
{
    /// <summary>Adds one problem per invalid record.</summary>
    /// <param name="assets">The records.</param>
    /// <param name="archiveBlobs">The blobs extracted from the archive.</param>
    /// <param name="blobs">The target blob store.</param>
    /// <param name="problems">Receives the problems.</param>
    public static void Check(
        IReadOnlyList<AssetDto> assets, IReadOnlyDictionary<string, TempUpload> archiveBlobs, BlobStore blobs, List<ToyArtProblemItem> problems)
    {
        ArgumentNullException.ThrowIfNull(assets);
        ArgumentNullException.ThrowIfNull(archiveBlobs);
        ArgumentNullException.ThrowIfNull(blobs);
        ArgumentNullException.ThrowIfNull(problems);
        var ids = new HashSet<string>(StringComparer.Ordinal);
        for (var index = 0; index < assets.Count; index++)
        {
            var record = assets[index];
            var where = string.Create(CultureInfo.InvariantCulture, $"assets[{index}]");
            if (record is null)
            {
                Add(problems, where, "must be an object");
                continue;
            }

            if (record.Kind is not (UploadFormatInfo.Texture or UploadFormatInfo.Mesh))
            {
                Add(problems, where + ".kind", "must be \"texture\" or \"mesh\"");
            }
            else if (!DocumentIds.IsAssetId(record.Id) || !record.Id.StartsWith(record.Kind + ".", StringComparison.Ordinal))
            {
                Add(problems, where + ".id", $"must be an Asset ID with the prefix \"{record.Kind}.\"");
            }
            else if (!ids.Add(record.Id))
            {
                Add(problems, where + ".id", $"\"{record.Id}\" appears more than once");
            }

            if (!UploadValidator.IsValidFileName(record.FileName))
            {
                Add(problems, where + ".fileName", "is not a valid upload file name");
            }

            if (string.IsNullOrEmpty(record.MediaType))
            {
                Add(problems, where + ".mediaType", "must not be empty");
            }

            CheckBlob(record, where, archiveBlobs, blobs, problems);
        }
    }

    private static void CheckBlob(
        AssetDto record, string where, IReadOnlyDictionary<string, TempUpload> archiveBlobs, BlobStore blobs, List<ToyArtProblemItem> problems)
    {
        if (!BlobStore.IsSha256Hex(record.Sha256))
        {
            Add(problems, where + ".sha256", "must be a lower-case hex SHA-256");
            return;
        }

        if (archiveBlobs.TryGetValue(record.Sha256, out var blob))
        {
            if (blob.Length != record.Size)
            {
                Add(problems, where + ".size", "does not match the size of its blob");
            }
        }
        else if (!File.Exists(blobs.PathOf(record.Sha256)))
        {
            Add(problems, where + ".sha256", "names a blob that is neither in the archive nor on this server");
        }
    }

    private static void Add(List<ToyArtProblemItem> problems, string field, string message) =>
        problems.Add(new ToyArtProblemItem(ProjectArchiveFormat.AssetsEntry, field + ": " + message));
}
