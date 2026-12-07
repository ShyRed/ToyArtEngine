using System.Globalization;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text.Json;
using ToyArtEngine.Server.Assets;
using ToyArtEngine.Server.Documents;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.Projects.Archive;

/// <summary>The outcome of <see cref="ProjectArchiveValidator.ValidateAsync"/>.</summary>
/// <param name="Archive">The checked archive; null when <paramref name="Problems"/> is not empty.</param>
/// <param name="Problems">Every problem; each path is the entry name (TAE8519).</param>
internal sealed record ArchiveValidationResult(ValidatedArchive? Archive, IReadOnlyList<ToyArtProblemItem> Problems);

/// <summary>
/// Checks a Project Archive before anything is written (M17 contract §11.3, invariant I5): the entry
/// names (only the four forms, so no path ever leaves its folder), the entry count and the total
/// uncompressed size, the manifest, every document (listed, hash, Project Document id, normalization,
/// canonical form), every blob (listed, size, hash) and every Asset record.
/// </summary>
internal sealed class ProjectArchiveValidator(BlobStore blobs, DocumentLimits limits)
{
    /// <summary>Validates the zip at <paramref name="zipPath"/>.</summary>
    /// <param name="zipPath">The received archive.</param>
    /// <param name="maxImportBytes"><c>Admin:MaxImportBytes</c>; the uncompressed total may be four times that.</param>
    /// <param name="cancellationToken">Aborts the checks (extracted temp files are deleted).</param>
    /// <returns>The checked archive, or every problem found.</returns>
    public async Task<ArchiveValidationResult> ValidateAsync(string zipPath, long maxImportBytes, CancellationToken cancellationToken)
    {
        var file = new FileStream(zipPath, FileMode.Open, FileAccess.Read, FileShare.Read, 81920, FileOptions.Asynchronous);
        await using (file.ConfigureAwait(false))
        {
            ZipArchive zip;
            try
            {
                zip = await ZipArchive.CreateAsync(file, ZipArchiveMode.Read, leaveOpen: true, entryNameEncoding: null, cancellationToken)
                    .ConfigureAwait(false);
            }
            catch (InvalidDataException)
            {
                return Fail(new ToyArtProblemItem("", "is not a zip archive"));
            }

            await using (zip.ConfigureAwait(false))
            {
                return await ValidateEntriesAsync(zip, maxImportBytes, cancellationToken).ConfigureAwait(false);
            }
        }
    }

    private async Task<ArchiveValidationResult> ValidateEntriesAsync(ZipArchive zip, long maxImportBytes, CancellationToken cancellationToken)
    {
        if (zip.Entries.Count > ProjectArchiveFormat.MaxEntries)
        {
            return Fail(new ToyArtProblemItem("", string.Create(CultureInfo.InvariantCulture, $"has more than {ProjectArchiveFormat.MaxEntries} entries")));
        }

        var expandedLimit = ProjectArchiveFormat.MaxExpansion * maxImportBytes;
        if (zip.Entries.Sum(entry => entry.Length) > expandedLimit)
        {
            return Fail(new ToyArtProblemItem("", string.Create(CultureInfo.InvariantCulture, $"unpacks to more than {expandedLimit} bytes")));
        }

        var problems = new List<ToyArtProblemItem>();
        var layout = ArchiveLayout.Read(zip, problems);
        if (problems.Count > 0)
        {
            return Fail([.. problems]);
        }

        var manifest = await ReadManifestAsync(layout.Manifest, maxImportBytes, problems, cancellationToken).ConfigureAwait(false);
        var assets = await ReadAssetsAsync(layout.Assets, maxImportBytes, problems, cancellationToken).ConfigureAwait(false);
        if (manifest is null || assets is null)
        {
            return Fail([.. problems]);
        }

        var documents = await ValidateDocumentsAsync(manifest, layout.Documents, problems, cancellationToken).ConfigureAwait(false);
        var extracted = await ExtractBlobsAsync(manifest, layout.Blobs, problems, cancellationToken).ConfigureAwait(false);
        var archive = new ValidatedArchive(documents, assets, extracted);
        AssetRecordValidation.Check(assets, extracted, blobs, problems);
        if (problems.Count > 0)
        {
            archive.Dispose();
            return Fail([.. problems]);
        }

        return new ArchiveValidationResult(archive, []);
    }

    private static async Task<ProjectArchiveManifest?> ReadManifestAsync(
        ZipArchiveEntry? entry, long maxBytes, List<ToyArtProblemItem> problems, CancellationToken cancellationToken)
    {
        const string Path = ProjectArchiveFormat.ManifestEntry;
        if (entry is null)
        {
            problems.Add(new ToyArtProblemItem(Path, "is missing"));
            return null;
        }

        var bytes = await ReadBoundedAsync(entry, maxBytes, problems, cancellationToken).ConfigureAwait(false);
        ProjectArchiveManifest? manifest = null;
        try
        {
            manifest = bytes is null ? null : JsonSerializer.Deserialize(bytes, ProjectArchiveJsonContext.Default.ProjectArchiveManifest);
        }
        catch (JsonException exception)
        {
            problems.Add(new ToyArtProblemItem(Path, "is not valid JSON: " + exception.Message));
            return null;
        }

        if (manifest is not { FormatVersion: ProjectArchiveFormat.FormatVersion, Documents: not null, Blobs: not null })
        {
            if (bytes is not null)
            {
                problems.Add(new ToyArtProblemItem(Path, "must be a format version 1 manifest with documents and blobs"));
            }

            return null;
        }

        return manifest;
    }

    private static async Task<IReadOnlyList<AssetDto>?> ReadAssetsAsync(
        ZipArchiveEntry? entry, long maxBytes, List<ToyArtProblemItem> problems, CancellationToken cancellationToken)
    {
        const string Path = ProjectArchiveFormat.AssetsEntry;
        if (entry is null)
        {
            problems.Add(new ToyArtProblemItem(Path, "is missing"));
            return null;
        }

        var bytes = await ReadBoundedAsync(entry, maxBytes, problems, cancellationToken).ConfigureAwait(false);
        try
        {
            var list = bytes is null ? null : JsonSerializer.Deserialize(bytes, ProjectArchiveJsonContext.Default.AssetListResponse);
            if (list?.Assets is null && bytes is not null)
            {
                problems.Add(new ToyArtProblemItem(Path, "must be an object with an \"assets\" array"));
            }

            return list?.Assets;
        }
        catch (JsonException exception)
        {
            problems.Add(new ToyArtProblemItem(Path, "is not valid JSON: " + exception.Message));
            return null;
        }
    }

    private async Task<IReadOnlyList<CanonicalDocument>> ValidateDocumentsAsync(
        ProjectArchiveManifest manifest, IReadOnlyDictionary<string, ZipArchiveEntry> entries, List<ToyArtProblemItem> problems, CancellationToken cancellationToken)
    {
        var listed = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var document in manifest.Documents)
        {
            if (document?.AssetId is null || document.Sha256 is null || !listed.TryAdd(document.AssetId, document.Sha256))
            {
                problems.Add(new ToyArtProblemItem(ProjectArchiveFormat.ManifestEntry, $"lists the document \"{document?.AssetId}\" twice or without a hash"));
            }
            else if (!entries.ContainsKey(document.AssetId))
            {
                problems.Add(new ToyArtProblemItem(ProjectArchiveFormat.DocumentEntry(document.AssetId), "is listed in toyart-project.json but missing"));
            }
        }

        var documents = new List<CanonicalDocument>();
        foreach (var (assetId, entry) in entries.OrderBy(pair => pair.Key, StringComparer.Ordinal))
        {
            if (await ValidateDocumentAsync(assetId, entry, listed, problems, cancellationToken).ConfigureAwait(false) is { } document)
            {
                documents.Add(document);
            }
        }

        return documents;
    }

    private async Task<CanonicalDocument?> ValidateDocumentAsync(
        string assetId, ZipArchiveEntry entry, Dictionary<string, string> listed, List<ToyArtProblemItem> problems, CancellationToken cancellationToken)
    {
        var path = entry.FullName;
        if (!listed.TryGetValue(assetId, out var sha256))
        {
            problems.Add(new ToyArtProblemItem(path, "is not listed in toyart-project.json"));
            return null;
        }

        if (!DocumentIds.IsDocumentId(assetId))
        {
            problems.Add(new ToyArtProblemItem(path, "is not a Project Document id (level., prefab., anim. or data.)"));
            return null;
        }

        var bytes = await ReadBoundedAsync(entry, limits.MaxBytes, problems, cancellationToken).ConfigureAwait(false);
        if (bytes is null)
        {
            return null;
        }

        if (Convert.ToHexStringLower(SHA256.HashData(bytes)) != sha256)
        {
            problems.Add(new ToyArtProblemItem(path, "does not match its sha256 in toyart-project.json"));
            return null;
        }

        var validation = DocumentValidation.Validate(bytes, assetId, limits);
        if (validation.Document is null)
        {
            problems.AddRange(validation.Problems.Select(problem => new ToyArtProblemItem(path, problem.Path + ": " + problem.Message)));
            return null;
        }

        if (!System.Text.Encoding.UTF8.GetBytes(validation.Document.Text).AsSpan().SequenceEqual(bytes))
        {
            problems.Add(new ToyArtProblemItem(path, "is not in canonical form"));
            return null;
        }

        return validation.Document;
    }

    private async Task<IReadOnlyDictionary<string, TempUpload>> ExtractBlobsAsync(
        ProjectArchiveManifest manifest, IReadOnlyDictionary<string, ZipArchiveEntry> entries, List<ToyArtProblemItem> problems, CancellationToken cancellationToken)
    {
        var listed = new Dictionary<string, long>(StringComparer.Ordinal);
        foreach (var blob in manifest.Blobs)
        {
            if (blob?.Sha256 is null || !listed.TryAdd(blob.Sha256, blob.Size))
            {
                problems.Add(new ToyArtProblemItem(ProjectArchiveFormat.ManifestEntry, $"lists the blob \"{blob?.Sha256}\" twice or without a hash"));
            }
            else if (!entries.ContainsKey(blob.Sha256))
            {
                problems.Add(new ToyArtProblemItem(ProjectArchiveFormat.BlobEntry(blob.Sha256), "is listed in toyart-project.json but missing"));
            }
        }

        var extracted = new Dictionary<string, TempUpload>(StringComparer.Ordinal);
        try
        {
            foreach (var (sha256, entry) in entries)
            {
                if (!listed.TryGetValue(sha256, out var size))
                {
                    problems.Add(new ToyArtProblemItem(entry.FullName, "is not listed in toyart-project.json"));
                    continue;
                }

                if (await ExtractBlobAsync(entry, sha256, size, problems, cancellationToken).ConfigureAwait(false) is { } upload)
                {
                    extracted[sha256] = upload;
                }
            }
        }
        catch
        {
            new ValidatedArchive([], [], extracted).Dispose();
            throw;
        }

        return extracted;
    }

    private async Task<TempUpload?> ExtractBlobAsync(
        ZipArchiveEntry entry, string sha256, long listedSize, List<ToyArtProblemItem> problems, CancellationToken cancellationToken)
    {
        if (entry.Length != listedSize)
        {
            problems.Add(new ToyArtProblemItem(entry.FullName, "does not have the size listed in toyart-project.json"));
            return null;
        }

        TempUpload? upload;
        var content = await entry.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using (content.ConfigureAwait(false))
        {
            upload = await blobs.ReceiveAsync(content, listedSize, cancellationToken).ConfigureAwait(false);
        }

        if (upload is null || upload.Length != listedSize || upload.Sha256 != sha256)
        {
            if (upload is not null)
            {
                File.Delete(upload.Path);
            }

            problems.Add(new ToyArtProblemItem(entry.FullName, "does not match its name (the SHA-256 of its bytes)"));
            return null;
        }

        return upload;
    }

    /// <summary>Reads an entry of at most <paramref name="maxBytes"/>, and never more than it declares (zip bomb guard).</summary>
    private static async Task<byte[]?> ReadBoundedAsync(ZipArchiveEntry entry, long maxBytes, List<ToyArtProblemItem> problems, CancellationToken cancellationToken)
    {
        if (entry.Length > maxBytes)
        {
            problems.Add(new ToyArtProblemItem(entry.FullName, string.Create(CultureInfo.InvariantCulture, $"is larger than {maxBytes} bytes")));
            return null;
        }

        var buffer = new byte[entry.Length + 1];
        var total = 0;
        var content = await entry.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using (content.ConfigureAwait(false))
        {
            int read;
            while (total < buffer.Length && (read = await content.ReadAsync(buffer.AsMemory(total), cancellationToken).ConfigureAwait(false)) > 0)
            {
                total += read;
            }
        }

        if (total != entry.Length)
        {
            problems.Add(new ToyArtProblemItem(entry.FullName, "does not unpack to its declared size"));
            return null;
        }

        return buffer[..total];
    }

    private static ArchiveValidationResult Fail(params ToyArtProblemItem[] problems) => new(null, problems);
}
