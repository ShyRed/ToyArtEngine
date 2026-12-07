using ToyArtEngine.Server.Assets;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Documents;
using ToyArtEngine.Server.Hosting;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Projects.Archive;

/// <summary>How an import treats content the archive does not contain.</summary>
internal enum ImportMode
{
    /// <summary>Creates and updates; keeps what the archive lacks (the default).</summary>
    Merge,

    /// <summary>Also deletes documents and Asset records the archive lacks.</summary>
    Replace,
}

/// <summary>What an import did to one document.</summary>
internal enum DocumentOutcome
{
    /// <summary>The document did not exist and was saved.</summary>
    Created,

    /// <summary>The document got new text.</summary>
    Updated,

    /// <summary>Its canonical text was already current; nothing was written.</summary>
    Unchanged,
}

/// <summary>
/// Writes a <see cref="ValidatedArchive"/> into the server's Project (M17 contract §11.3, ADR 0115):
/// Asset records and their blobs like an upload (and, in files mode, the uploaded source files),
/// then documents through <see cref="IDocumentStore"/> like an editor save. A document whose canonical
/// text is already current (the stored text normalized, so a hand-written base file counts too) is
/// left alone, so it gets no new revision.
/// </summary>
internal sealed class ProjectArchiveImporter(
    IDocumentStore documents, AssetRepository assets, BlobStore blobs, ContentUploadWriter writer, ProjectContent project, DocumentLimits limits)
{
    /// <summary>
    /// The checks that need the target's state, still before any write. In files mode every record owns
    /// one <c>source/uploads/&lt;fileName&gt;</c>: no two records may share a file name, and a new record,
    /// or one whose file name changes, must not replace another file of that name (TAE8812 for an upload).
    /// </summary>
    /// <param name="archive">The checked archive.</param>
    /// <param name="cancellationToken">Aborts the reads.</param>
    /// <returns>Every problem (path <c>assets.json</c>).</returns>
    public async Task<IReadOnlyList<ToyArtProblemItem>> CheckTargetAsync(ValidatedArchive archive, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(archive);
        var problems = new List<ToyArtProblemItem>();
        if (!writer.Enabled)
        {
            return problems;
        }

        var fileNames = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var record in archive.Assets)
        {
            if (!fileNames.TryAdd(record.FileName, record.Id))
            {
                problems.Add(new ToyArtProblemItem(
                    ProjectArchiveFormat.AssetsEntry, $"{record.Id}: the file name {record.FileName} is also used by {fileNames[record.FileName]}"));
            }
        }

        var existing = (await assets.ListAsync(project.ProjectId, cancellationToken).ConfigureAwait(false))
            .ToDictionary(record => record.AssetId, record => record.FileName, StringComparer.Ordinal);
        foreach (var record in archive.Assets)
        {
            if (existing.TryGetValue(record.Id, out var currentFileName) && currentFileName == record.FileName)
            {
                continue; // Its own file: an update writes over it, like the record it replaces.
            }

            if (!await writer.CanWriteAsync(record.FileName, record.Sha256, record.Id, cancellationToken).ConfigureAwait(false))
            {
                problems.Add(new ToyArtProblemItem(
                    ProjectArchiveFormat.AssetsEntry, $"{record.Id}: {ContentUploadWriter.UploadsFolder}/{record.FileName} exists with other content"));
            }
        }

        return problems;
    }

    /// <summary>Writes the archive.</summary>
    /// <param name="archive">The checked archive.</param>
    /// <param name="mode">Merge or replace.</param>
    /// <param name="authorId">The importing admin's Account id, or null for an Admin API Key.</param>
    /// <param name="cancellationToken">Aborts between writes (a re-import completes a partial import).</param>
    /// <returns>What changed.</returns>
    /// <exception cref="ToyArtException">TAE8805 when a document keeps changing under the import.</exception>
    public async Task<ImportResultDto> ImportAsync(ValidatedArchive archive, ImportMode mode, string? authorId, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(archive);
        var assetCounts = await ImportAssetsAsync(archive, mode, authorId, cancellationToken).ConfigureAwait(false);
        var documentCounts = await ImportDocumentsAsync(archive, mode, authorId, cancellationToken).ConfigureAwait(false);
        return new ImportResultDto(documentCounts, assetCounts);
    }

    private async Task<ImportedAssets> ImportAssetsAsync(ValidatedArchive archive, ImportMode mode, string? authorId, CancellationToken cancellationToken)
    {
        var existing = (await assets.ListAsync(project.ProjectId, cancellationToken).ConfigureAwait(false))
            .ToDictionary(record => record.AssetId, StringComparer.Ordinal);
        int added = 0, updated = 0, unchanged = 0;
        foreach (var record in archive.Assets)
        {
            var current = existing.GetValueOrDefault(record.Id);
            if (current is not null && IsSame(current, record))
            {
                unchanged++;
                continue;
            }

            var row = new AssetRecord(
                project.ProjectId, record.Id, record.Kind, record.MediaType, record.FileName, record.Sha256, record.Size,
                record.Width, record.Height, authorId, record.CreatedAt);
            using (await blobs.LockAsync(record.Sha256, cancellationToken).ConfigureAwait(false))
            {
                if (archive.Blobs.TryGetValue(record.Sha256, out var blob))
                {
                    blobs.Commit(blob); // Idempotent: an existing blob with that hash is kept.
                }

                await assets.UpsertAsync(row, cancellationToken).ConfigureAwait(false);
            }

            if (current is not null)
            {
                await ReleaseAsync(current, keepFile: current.FileName == record.FileName).ConfigureAwait(false);
                updated++;
            }
            else
            {
                added++;
            }

            await writer.WriteAsync(record.FileName, blobs.PathOf(record.Sha256), record.Id, cancellationToken).ConfigureAwait(false);
        }

        if (mode == ImportMode.Replace)
        {
            var kept = archive.Assets.Select(record => record.Id).ToHashSet(StringComparer.Ordinal);
            foreach (var record in existing.Values.Where(record => !kept.Contains(record.AssetId)))
            {
                if (await assets.DeleteAsync(project.ProjectId, record.AssetId, cancellationToken).ConfigureAwait(false))
                {
                    await ReleaseAsync(record, keepFile: false).ConfigureAwait(false);
                }
            }
        }

        return new ImportedAssets(added, updated, unchanged);
    }

    /// <summary>After a row changed or went: deletes its old blob when no row uses it (as the Asset delete route does) and its old source file.</summary>
    private async Task ReleaseAsync(AssetRecord previous, bool keepFile)
    {
        using (await blobs.LockAsync(previous.Sha256, CancellationToken.None).ConfigureAwait(false))
        {
            if (!await assets.IsHashReferencedAsync(previous.Sha256, CancellationToken.None).ConfigureAwait(false))
            {
                blobs.Delete(previous.Sha256);
            }
        }

        if (!keepFile)
        {
            writer.Delete(previous.FileName);
        }
    }

    private async Task<ImportedDocuments> ImportDocumentsAsync(ValidatedArchive archive, ImportMode mode, string? authorId, CancellationToken cancellationToken)
    {
        int created = 0, updated = 0, deleted = 0, unchanged = 0;
        foreach (var document in archive.Documents)
        {
            switch (await SaveAsync(document, authorId, cancellationToken).ConfigureAwait(false))
            {
                case DocumentOutcome.Created:
                    created++;
                    break;
                case DocumentOutcome.Updated:
                    updated++;
                    break;
                default:
                    unchanged++;
                    break;
            }
        }

        if (mode == ImportMode.Replace)
        {
            var kept = archive.Documents.Select(document => document.AssetId).ToHashSet(StringComparer.Ordinal);
            foreach (var summary in await documents.ListAsync(null, cancellationToken).ConfigureAwait(false))
            {
                if (!kept.Contains(summary.Id) && await DeleteAsync(summary, authorId, cancellationToken).ConfigureAwait(false))
                {
                    deleted++;
                }
            }
        }

        return new ImportedDocuments(created, updated, deleted, unchanged);
    }

    /// <summary>Saves one document unless its canonical text is current. A conflict retries once with the new revision.</summary>
    private async Task<DocumentOutcome> SaveAsync(CanonicalDocument document, string? authorId, CancellationToken cancellationToken)
    {
        for (var attempt = 0; attempt < 2; attempt++)
        {
            var current = await documents.GetAsync(document.AssetId, cancellationToken).ConfigureAwait(false);
            if (current is not null && CanonicalTextOf(current) == document.Text)
            {
                return DocumentOutcome.Unchanged;
            }

            var result = await documents.SaveAsync(document.AssetId, document, current?.Revision, authorId, cancellationToken).ConfigureAwait(false);
            if (result.Status is SaveStatus.Created or SaveStatus.Updated)
            {
                return result.Status == SaveStatus.Created ? DocumentOutcome.Created : DocumentOutcome.Updated;
            }
        }

        throw ServerErrors.RevisionConflict(document.AssetId);
    }

    /// <summary>Deletes one document (replace mode); false when it was already gone. A conflict retries once.</summary>
    private async Task<bool> DeleteAsync(DocumentSummary summary, string? authorId, CancellationToken cancellationToken)
    {
        var revision = summary.Revision;
        for (var attempt = 0; attempt < 2; attempt++)
        {
            var result = await documents.DeleteAsync(summary.Id, revision, authorId, cancellationToken).ConfigureAwait(false);
            switch (result.Status)
            {
                case SaveStatus.Deleted:
                    return true;
                case SaveStatus.NotFound:
                    return false;
                case SaveStatus.Conflict when result.Revision is null:
                    return false;
                case SaveStatus.Conflict:
                    revision = result.Revision;
                    break;
            }
        }

        throw ServerErrors.RevisionConflict(summary.Id);
    }

    /// <summary>
    /// The stored text in canonical form. A base file or a files-mode file is returned as written, so a
    /// hand-written one may differ from its canonical form (the export normalizes it the same way).
    /// </summary>
    private string? CanonicalTextOf(StoredDocument current) =>
        DocumentValidation.Validate(System.Text.Encoding.UTF8.GetBytes(current.Text), current.Id, limits).Document?.Text;

    private static bool IsSame(AssetRecord current, AssetDto record) =>
        current.Kind == record.Kind && current.MediaType == record.MediaType && current.FileName == record.FileName
        && current.Sha256 == record.Sha256 && current.Size == record.Size && current.Width == record.Width && current.Height == record.Height;
}
