using ToyArtEngine.Server.Documents;

namespace ToyArtEngine.Server.Projects;

/// <summary>
/// The Project Document store (§10.1): files mode (<see cref="FileDocumentStore"/>) or database mode
/// (<see cref="DatabaseDocumentStore"/>), behind one HTTP API. Revisions are opaque tokens.
/// </summary>
internal interface IDocumentStore
{
    /// <summary>"files" or "database": the <c>mode</c> tag of <c>toyart.documents.saved</c>.</summary>
    string Mode { get; }

    /// <summary>The <c>source</c> of a history answer: "git" (files mode) or "database".</summary>
    string HistorySource { get; }

    /// <summary>Every stored Project Document (deleted ones excluded), sorted by id; only ids starting with <paramref name="prefix"/> when given.</summary>
    ValueTask<IReadOnlyList<DocumentSummary>> ListAsync(string? prefix, CancellationToken cancellationToken);

    /// <summary>The current text and Revision of a document, or null when there is none (or it is deleted).</summary>
    ValueTask<StoredDocument?> GetAsync(string assetId, CancellationToken cancellationToken);

    /// <summary>Writes canonical text when expectedRevision matches (null = must not exist); else a conflict. authorId is the saving Account, or null (an Admin API Key).</summary>
    ValueTask<SaveResult> SaveAsync(string assetId, CanonicalDocument document, string? expectedRevision, string? authorId, CancellationToken cancellationToken);

    /// <summary>Deletes the document when <paramref name="expectedRevision"/> is its current Revision; else a conflict.</summary>
    ValueTask<SaveResult> DeleteAsync(string assetId, string expectedRevision, string? authorId, CancellationToken cancellationToken);

    /// <summary>The stored Revisions of a document, newest first (always empty in files mode: git is the history).</summary>
    ValueTask<IReadOnlyList<RevisionInfo>> HistoryAsync(string assetId, CancellationToken cancellationToken);
}

/// <summary>The <c>source</c> values of a document listing.</summary>
internal static class DocumentSources
{
    /// <summary>A file in the content folder (files mode).</summary>
    public const string Files = "files";

    /// <summary>A stored Revision (database mode).</summary>
    public const string Database = "database";

    /// <summary>A shipped file under the read-only base folder (database mode, never saved).</summary>
    public const string Base = "base";
}

/// <summary>A validated document ready to store: its canonical text and content hash (§12).</summary>
/// <param name="AssetId">The envelope <c>id</c>.</param>
/// <param name="Type">The envelope <c>type</c>.</param>
/// <param name="Text">Canonical JSON with the final newline.</param>
/// <param name="ContentHash"><c>sha256-&lt;hex&gt;</c> of the canonical MessagePack.</param>
internal sealed record CanonicalDocument(string AssetId, string Type, string Text, string ContentHash)
{
    /// <summary>The canonical forms of a normalized document whose envelope was checked.</summary>
    /// <param name="document">The document; <c>id</c> and <c>type</c> must be strings.</param>
    /// <returns>Its canonical text and content hash.</returns>
    public static CanonicalDocument From(NormalizedDocument document)
    {
        ArgumentNullException.ThrowIfNull(document);
        return new CanonicalDocument(
            document.Id ?? throw new ArgumentException("The document has no string id.", nameof(document)),
            document.Type ?? throw new ArgumentException("The document has no string type.", nameof(document)),
            CanonicalJson.Format(document),
            CanonicalMessagePack.ContentHash(document));
    }
}

/// <summary>A Project Document in a listing.</summary>
/// <param name="Id">The Asset ID.</param>
/// <param name="Type">The envelope <c>type</c>.</param>
/// <param name="Revision">The current Revision.</param>
/// <param name="Source">One of <see cref="DocumentSources"/>.</param>
internal sealed record DocumentSummary(string Id, string Type, string Revision, string Source);

/// <summary>The current state of a Project Document.</summary>
/// <param name="Id">The Asset ID.</param>
/// <param name="Type">The envelope <c>type</c>.</param>
/// <param name="Text">The stored text (canonical JSON when the server wrote it).</param>
/// <param name="Revision">The current Revision.</param>
/// <param name="Source">One of <see cref="DocumentSources"/>.</param>
internal sealed record StoredDocument(string Id, string Type, string Text, string Revision, string Source);

/// <summary>What a save or delete did.</summary>
internal enum SaveStatus
{
    /// <summary>The document did not exist and was written.</summary>
    Created,

    /// <summary>The document was replaced (or was already equal, so nothing was written).</summary>
    Updated,

    /// <summary>The document was deleted.</summary>
    Deleted,

    /// <summary>The expected Revision is not the current one; nothing was written.</summary>
    Conflict,

    /// <summary>A Revision was expected but the document does not exist.</summary>
    NotFound,
}

/// <summary>The outcome of a save or delete.</summary>
/// <param name="Status">What happened.</param>
/// <param name="Revision">The new Revision (Created, Updated), the current one (Conflict), or null.</param>
internal sealed record SaveResult(SaveStatus Status, string? Revision)
{
    /// <summary>
    /// The write precondition shared by both stores: null when <paramref name="expected"/> matches
    /// <paramref name="current"/> (both null: create a new document), otherwise the Conflict (with the
    /// current Revision) or NotFound answer.
    /// </summary>
    /// <param name="current">The document's current Revision, or null when it does not exist.</param>
    /// <param name="expected">The Revision the write is based on, or null for "must not exist".</param>
    /// <returns>Null to proceed, or the answer to give.</returns>
    public static SaveResult? CheckPrecondition(string? current, string? expected)
    {
        if (expected is null)
        {
            return current is null ? null : new SaveResult(SaveStatus.Conflict, current);
        }

        if (current is null)
        {
            return new SaveResult(SaveStatus.NotFound, null);
        }

        return current == expected ? null : new SaveResult(SaveStatus.Conflict, current);
    }
}

/// <summary>One stored Revision (database mode).</summary>
/// <param name="Revision">The Revision token, <c>r&lt;n&gt;</c>.</param>
/// <param name="AuthorId">The saving Account, or null.</param>
/// <param name="CreatedAt">When it was stored.</param>
/// <param name="ContentHash">The content hash of the saved document (the empty-document hash for a deletion).</param>
/// <param name="Deleted">True when this Revision deleted the document.</param>
internal sealed record RevisionInfo(string Revision, string? AuthorId, DateTimeOffset CreatedAt, string ContentHash, bool Deleted);
