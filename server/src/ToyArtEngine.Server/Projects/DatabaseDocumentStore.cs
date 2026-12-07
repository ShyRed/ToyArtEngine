using System.Globalization;
using System.Text;
using ToyArtEngine.Server.Documents;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Projects;

/// <summary>
/// Database mode (§10.3, the Production default): saves append Revisions (<c>r1</c>, <c>r2</c>, …) to
/// <c>document_revisions</c> with their history; reads fall back to the shipped file in the read-only
/// base folder (<c>ToyArt:Project:ContentRoot</c>) while a document has no stored Revision. A deletion
/// appends a Revision without text; saving an unchanged document appends nothing.
/// </summary>
internal sealed class DatabaseDocumentStore : IDocumentStore
{
    /// <summary>The content hash recorded for a deletion: the hash of no bytes.</summary>
    public static readonly string DeletedContentHash = CanonicalMessagePack.HashOf([]);

    private readonly string _projectId;
    private readonly DocumentRepository _repository;
    private readonly ContentFolderIndex? _baseIndex;
    private readonly TimeProvider _time;

    /// <summary>A store over the database, with an optional read-only base folder.</summary>
    /// <param name="projectId">The server's Project id.</param>
    /// <param name="repository">The Revision rows.</param>
    /// <param name="baseIndex">The shipped content folder, or null when none is configured.</param>
    /// <param name="time">The clock of the Revision timestamps.</param>
    public DatabaseDocumentStore(string projectId, DocumentRepository repository, ContentFolderIndex? baseIndex, TimeProvider time)
    {
        _projectId = projectId;
        _repository = repository;
        _baseIndex = baseIndex;
        _time = time;
    }

    /// <inheritdoc/>
    public string Mode => "database";

    /// <inheritdoc/>
    public string HistorySource => "database";

    /// <summary>The Revision token of a stored row: <c>r&lt;n&gt;</c>.</summary>
    /// <param name="revision">The row's revision number.</param>
    /// <returns>The token.</returns>
    public static string TokenOf(long revision) => "r" + revision.ToString(CultureInfo.InvariantCulture);

    /// <inheritdoc/>
    public async ValueTask<IReadOnlyList<DocumentSummary>> ListAsync(string? prefix, CancellationToken cancellationToken)
    {
        var rows = await _repository.ListLatestAsync(_projectId, prefix, cancellationToken).ConfigureAwait(false);
        var stored = rows.ToDictionary(row => row.AssetId, StringComparer.Ordinal);
        var documents = rows
            .Where(row => row.Text is not null && DocumentIds.IsDocumentId(row.AssetId))
            .Select(row => new DocumentSummary(row.AssetId, row.Format, TokenOf(row.Revision), DocumentSources.Database))
            .ToList();
        foreach (var file in _baseIndex?.List() ?? [])
        {
            if (DocumentIds.IsDocumentId(file.Id)
                && !stored.ContainsKey(file.Id)
                && (prefix is null || file.Id.StartsWith(prefix, StringComparison.Ordinal)))
            {
                var bytes = await File.ReadAllBytesAsync(file.FullPath, cancellationToken).ConfigureAwait(false);
                documents.Add(new DocumentSummary(file.Id, file.Type, CanonicalMessagePack.HashOf(bytes), DocumentSources.Base));
            }
        }

        documents.Sort((a, b) => string.CompareOrdinal(a.Id, b.Id));
        return documents;
    }

    /// <inheritdoc/>
    public async ValueTask<StoredDocument?> GetAsync(string assetId, CancellationToken cancellationToken)
    {
        var state = await CurrentAsync(assetId, cancellationToken).ConfigureAwait(false);
        return state.Document;
    }

    /// <inheritdoc/>
    public async ValueTask<SaveResult> SaveAsync(
        string assetId, CanonicalDocument document, string? expectedRevision, string? authorId, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(document);
        var state = await CurrentAsync(assetId, cancellationToken).ConfigureAwait(false);
        var precondition = SaveResult.CheckPrecondition(state.Document?.Revision, expectedRevision);
        if (precondition is not null)
        {
            return precondition;
        }

        var unchanged = state.Document is not null
            && (state.Latest is { Text: not null } latest ? latest.ContentHash == document.ContentHash : state.Document.Text == document.Text);
        if (unchanged)
        {
            return new SaveResult(SaveStatus.Updated, state.Document!.Revision);
        }

        var result = await _repository.AppendAsync(
            _projectId, assetId, state.Latest?.Revision ?? 0, document.Type, document.ContentHash, document.Text, authorId,
            _time.GetUtcNow(), cancellationToken).ConfigureAwait(false);
        if (!result.Appended)
        {
            return await ConflictAsync(assetId, cancellationToken).ConfigureAwait(false);
        }

        return new SaveResult(state.Document is null ? SaveStatus.Created : SaveStatus.Updated, TokenOf(result.Revision));
    }

    /// <inheritdoc/>
    public async ValueTask<SaveResult> DeleteAsync(string assetId, string expectedRevision, string? authorId, CancellationToken cancellationToken)
    {
        var state = await CurrentAsync(assetId, cancellationToken).ConfigureAwait(false);
        var precondition = SaveResult.CheckPrecondition(state.Document?.Revision, expectedRevision);
        if (precondition is not null)
        {
            return precondition;
        }

        var result = await _repository.AppendAsync(
            _projectId, assetId, state.Latest?.Revision ?? 0, state.Document!.Type, DeletedContentHash, null, authorId,
            _time.GetUtcNow(), cancellationToken).ConfigureAwait(false);
        return result.Appended
            ? new SaveResult(SaveStatus.Deleted, null)
            : await ConflictAsync(assetId, cancellationToken).ConfigureAwait(false);
    }

    /// <inheritdoc/>
    public async ValueTask<IReadOnlyList<RevisionInfo>> HistoryAsync(string assetId, CancellationToken cancellationToken)
    {
        var rows = await _repository.HistoryAsync(_projectId, assetId, cancellationToken).ConfigureAwait(false);
        return rows
            .Select(row => new RevisionInfo(TokenOf(row.Revision), row.AuthorId, row.CreatedAt, row.ContentHash, row.Text is null))
            .ToArray();
    }

    /// <summary>A concurrent writer appended first: report its Revision.</summary>
    private async Task<SaveResult> ConflictAsync(string assetId, CancellationToken cancellationToken)
    {
        var state = await CurrentAsync(assetId, cancellationToken).ConfigureAwait(false);
        return new SaveResult(SaveStatus.Conflict, state.Document?.Revision);
    }

    /// <summary>The newest stored row (possibly a deletion) and the document it makes current, if any.</summary>
    private async Task<DocumentState> CurrentAsync(string assetId, CancellationToken cancellationToken)
    {
        var latest = await _repository.GetLatestAsync(_projectId, assetId, cancellationToken).ConfigureAwait(false);
        if (latest is not null)
        {
            var document = latest.Text is null
                ? null
                : new StoredDocument(assetId, latest.Format, latest.Text, TokenOf(latest.Revision), DocumentSources.Database);
            return new DocumentState(latest, document);
        }

        var file = _baseIndex?.Find(assetId);
        if (file is null)
        {
            return new DocumentState(null, null);
        }

        var bytes = await File.ReadAllBytesAsync(file.FullPath, cancellationToken).ConfigureAwait(false);
        return new DocumentState(
            null,
            new StoredDocument(file.Id, file.Type, Encoding.UTF8.GetString(bytes), CanonicalMessagePack.HashOf(bytes), DocumentSources.Base));
    }

    private sealed record DocumentState(DocumentRevisionRecord? Latest, StoredDocument? Document);
}
