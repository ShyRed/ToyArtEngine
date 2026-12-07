using ToyArtEngine.Server.Assets;

namespace ToyArtEngine.Server.Projects.Archive;

/// <summary>
/// A Project Archive that passed every check of M17 contract §11.3: its canonical documents, its Asset
/// records, and its blobs already extracted to verified temp files. Disposing it deletes the temp
/// files that were not committed to the blob store.
/// </summary>
/// <param name="Documents">Every document, sorted by Asset ID.</param>
/// <param name="Assets">Every Asset record of <c>assets.json</c>.</param>
/// <param name="Blobs">The extracted blobs by hash.</param>
internal sealed record ValidatedArchive(
    IReadOnlyList<CanonicalDocument> Documents,
    IReadOnlyList<AssetDto> Assets,
    IReadOnlyDictionary<string, TempUpload> Blobs) : IDisposable
{
    /// <inheritdoc/>
    public void Dispose()
    {
        foreach (var blob in Blobs.Values)
        {
            File.Delete(blob.Path);
        }
    }
}
