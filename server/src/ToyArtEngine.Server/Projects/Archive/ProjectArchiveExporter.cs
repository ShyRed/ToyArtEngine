using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using ToyArtEngine.Server.Assets;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Documents;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Projects.Archive;

/// <summary>A written Project Archive in a temp file.</summary>
/// <param name="Path">The temp file; the caller deletes it.</param>
/// <param name="FileName">The download name.</param>
/// <param name="Documents">How many documents it holds.</param>
/// <param name="Blobs">How many blobs it holds.</param>
/// <param name="Bytes">The zip's size.</param>
internal sealed record ExportedArchive(string Path, string FileName, int Documents, int Blobs, long Bytes);

/// <summary>
/// Writes the server's Project as a Project Archive (M17 contract §11.2, ADR 0115): the current
/// revision of every document through <see cref="IDocumentStore"/> (as canonical text), the Asset
/// records and their blobs. The same state always gives the same bytes, apart from the export time.
/// </summary>
internal sealed class ProjectArchiveExporter(
    IDocumentStore documents, AssetRepository assets, BlobStore blobs, ProjectContent project, DocumentLimits limits, TimeProvider time)
{
    /// <summary>Writes the archive into a new temp file under the blob store's temp folder.</summary>
    /// <param name="cancellationToken">Aborts the export (the temp file is deleted).</param>
    /// <returns>The archive.</returns>
    /// <exception cref="ToyArtException">TAE8806 when a stored document is not valid; TAE8811 when an Asset's blob is missing.</exception>
    public async Task<ExportedArchive> ExportAsync(CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow();
        var exportedAt = new DateTimeOffset(now.Year, now.Month, now.Day, now.Hour, now.Minute, now.Second, TimeSpan.Zero);
        var texts = await ReadDocumentsAsync(cancellationToken).ConfigureAwait(false);
        var records = await assets.ListAsync(project.ProjectId, cancellationToken).ConfigureAwait(false);
        var blobFiles = new SortedDictionary<string, string>(StringComparer.Ordinal);
        foreach (var record in records)
        {
            var blobPath = blobs.PathOf(record.Sha256);
            if (!File.Exists(blobPath))
            {
                throw ServerErrors.AssetNotFound(record.AssetId);
            }

            blobFiles[record.Sha256] = blobPath;
        }

        var manifest = new ProjectArchiveManifest(
            ProjectArchiveFormat.FormatVersion,
            project.ProjectId,
            EngineVersion.Current,
            exportedAt,
            [.. texts.Select(entry => new ArchivedDocument(entry.Key, Convert.ToHexStringLower(SHA256.HashData(entry.Value))))],
            [.. blobFiles.Select(entry => new ArchivedBlob(entry.Key, new FileInfo(entry.Value).Length))]);
        var assetList = new AssetListResponse([.. records.Select(AssetEndpoints.ToDto)]);

        Directory.CreateDirectory(blobs.TempFolder);
        var path = Path.Combine(blobs.TempFolder, "export-" + Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16)) + ".zip");
        try
        {
            await WriteZipAsync(path, exportedAt, manifest, texts, assetList, blobFiles, cancellationToken).ConfigureAwait(false);
            return new ExportedArchive(
                path, ProjectArchiveFormat.FileName(project.ProjectId, exportedAt), texts.Count, blobFiles.Count, new FileInfo(path).Length);
        }
        catch
        {
            File.Delete(path);
            throw;
        }
    }

    /// <summary>The canonical UTF-8 text of every current document, sorted by Asset ID.</summary>
    private async Task<SortedDictionary<string, byte[]>> ReadDocumentsAsync(CancellationToken cancellationToken)
    {
        var texts = new SortedDictionary<string, byte[]>(StringComparer.Ordinal);
        foreach (var summary in await documents.ListAsync(null, cancellationToken).ConfigureAwait(false))
        {
            var stored = await documents.GetAsync(summary.Id, cancellationToken).ConfigureAwait(false);
            if (stored is null)
            {
                continue; // Deleted since the listing.
            }

            // Stored revisions are canonical already; a shipped base file may not be, so it is normalized like a save.
            var validation = DocumentValidation.Validate(Encoding.UTF8.GetBytes(stored.Text), stored.Id, limits);
            texts[stored.Id] = Encoding.UTF8.GetBytes(validation.Document?.Text ?? throw ServerErrors.InvalidDocument(stored.Id));
        }

        return texts;
    }

    private static async Task WriteZipAsync(
        string path,
        DateTimeOffset exportedAt,
        ProjectArchiveManifest manifest,
        SortedDictionary<string, byte[]> texts,
        AssetListResponse assetList,
        SortedDictionary<string, string> blobFiles,
        CancellationToken cancellationToken)
    {
        var file = new FileStream(path, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None);
        await using (file.ConfigureAwait(false))
        {
            var zip = new ZipArchive(file, ZipArchiveMode.Create, leaveOpen: true);
            await using (zip.ConfigureAwait(false))
            {
                await WriteEntryAsync(zip, ProjectArchiveFormat.ManifestEntry, exportedAt, JsonBytes(manifest, ProjectArchiveJsonContext.Default.ProjectArchiveManifest), cancellationToken)
                    .ConfigureAwait(false);
                foreach (var (assetId, text) in texts)
                {
                    await WriteEntryAsync(zip, ProjectArchiveFormat.DocumentEntry(assetId), exportedAt, text, cancellationToken).ConfigureAwait(false);
                }

                await WriteEntryAsync(zip, ProjectArchiveFormat.AssetsEntry, exportedAt, JsonBytes(assetList, ProjectArchiveJsonContext.Default.AssetListResponse), cancellationToken)
                    .ConfigureAwait(false);
                foreach (var (sha256, blobPath) in blobFiles)
                {
                    var entry = zip.CreateEntry(ProjectArchiveFormat.BlobEntry(sha256), CompressionLevel.Optimal);
                    entry.LastWriteTime = exportedAt;
                    var output = await entry.OpenAsync(cancellationToken).ConfigureAwait(false);
                    await using (output.ConfigureAwait(false))
                    {
                        var input = File.OpenRead(blobPath);
                        await using (input.ConfigureAwait(false))
                        {
                            await input.CopyToAsync(output, cancellationToken).ConfigureAwait(false);
                        }
                    }
                }
            }
        }
    }

    private static async Task WriteEntryAsync(ZipArchive zip, string name, DateTimeOffset time, byte[] bytes, CancellationToken cancellationToken)
    {
        var entry = zip.CreateEntry(name, CompressionLevel.Optimal);
        entry.LastWriteTime = time;
        var output = await entry.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using (output.ConfigureAwait(false))
        {
            await output.WriteAsync(bytes, cancellationToken).ConfigureAwait(false);
        }
    }

    private static byte[] JsonBytes<T>(T value, System.Text.Json.Serialization.Metadata.JsonTypeInfo<T> typeInfo) =>
        [.. JsonSerializer.SerializeToUtf8Bytes(value, typeInfo), (byte)'\n'];
}
