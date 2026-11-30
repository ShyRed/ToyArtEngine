using System.Globalization;
using Microsoft.Data.Sqlite;

namespace ToyArtEngine.Server.Storage;

/// <summary>A row of <c>document_revisions</c>: one stored Revision of a Project Document (database mode).</summary>
/// <param name="ProjectId">The Project.</param>
/// <param name="AssetId">The document's Asset ID.</param>
/// <param name="Revision">1, 2, 3 … per document.</param>
/// <param name="Format">The envelope "type".</param>
/// <param name="ContentHash"><c>sha256-&lt;hex&gt;</c> of the canonical MessagePack.</param>
/// <param name="Text">Canonical JSON; null when this Revision deleted the document.</param>
/// <param name="AuthorId">The saving Account, or null once deleted.</param>
/// <param name="CreatedAt">Save time.</param>
internal sealed record DocumentRevisionRecord(
    string ProjectId,
    string AssetId,
    long Revision,
    string Format,
    string ContentHash,
    string? Text,
    string? AuthorId,
    DateTimeOffset CreatedAt);

/// <summary>The outcome of <see cref="DocumentRepository.AppendAsync"/>.</summary>
/// <param name="Appended">False when the newest stored Revision was not the expected one (a conflict).</param>
/// <param name="Revision">The new Revision when appended, else the newest stored one (0 = none).</param>
internal sealed record DocumentAppendResult(bool Appended, long Revision);

/// <summary>Project Document Revisions (§8.4, §10.3). Appends run in one transaction; literal, parameterized SQL only (S1).</summary>
internal sealed class DocumentRepository(SqliteDatabase database)
{
    /// <summary>The newest Revision of a document (possibly a deletion), or null when none is stored.</summary>
    public async Task<DocumentRevisionRecord?> GetLatestAsync(string projectId, string assetId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT project_id, asset_id, revision, format, content_hash, text, author_id, created_at
            FROM document_revisions WHERE project_id = $projectId AND asset_id = $assetId
            ORDER BY revision DESC LIMIT 1;
            """;
        SqliteValues.Add(command, "$projectId", projectId);
        SqliteValues.Add(command, "$assetId", assetId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        return await reader.ReadAsync(cancellationToken).ConfigureAwait(false) ? Read(reader) : null;
    }

    /// <summary>
    /// The newest Revision of every stored document of a Project (deletions included), sorted by
    /// Asset ID; only ids starting with <paramref name="prefix"/> when it is given.
    /// </summary>
    public async Task<IReadOnlyList<DocumentRevisionRecord>> ListLatestAsync(string projectId, string? prefix, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT d.project_id, d.asset_id, d.revision, d.format, d.content_hash, d.text, d.author_id, d.created_at
            FROM document_revisions d
            WHERE d.project_id = $projectId
              AND ($prefix IS NULL OR substr(d.asset_id, 1, length($prefix)) = $prefix)
              AND d.revision = (SELECT MAX(r.revision) FROM document_revisions r
                                WHERE r.project_id = d.project_id AND r.asset_id = d.asset_id)
            ORDER BY d.asset_id;
            """;
        SqliteValues.Add(command, "$projectId", projectId);
        SqliteValues.Add(command, "$prefix", prefix);
        return await ReadAllAsync(command, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Every stored Revision of a document, newest first.</summary>
    public async Task<IReadOnlyList<DocumentRevisionRecord>> HistoryAsync(string projectId, string assetId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT project_id, asset_id, revision, format, content_hash, text, author_id, created_at
            FROM document_revisions WHERE project_id = $projectId AND asset_id = $assetId
            ORDER BY revision DESC;
            """;
        SqliteValues.Add(command, "$projectId", projectId);
        SqliteValues.Add(command, "$assetId", assetId);
        return await ReadAllAsync(command, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// Appends Revision n + 1 in one transaction when the newest stored Revision is
    /// <paramref name="expectedLatestRevision"/> (0 = no Revision stored yet); otherwise appends
    /// nothing and reports the newest one. <paramref name="text"/> null records a deletion.
    /// </summary>
    public async Task<DocumentAppendResult> AppendAsync(
        string projectId,
        string assetId,
        long expectedLatestRevision,
        string format,
        string contentHash,
        string? text,
        string? authorId,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var transaction = (SqliteTransaction)await connection.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);
        long latest;
        await using (var find = connection.CreateCommand())
        {
            find.Transaction = transaction;
            find.CommandText = "SELECT COALESCE(MAX(revision), 0) FROM document_revisions WHERE project_id = $projectId AND asset_id = $assetId;";
            SqliteValues.Add(find, "$projectId", projectId);
            SqliteValues.Add(find, "$assetId", assetId);
            latest = Convert.ToInt64(await find.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false), CultureInfo.InvariantCulture);
        }

        if (latest != expectedLatestRevision)
        {
            return new DocumentAppendResult(false, latest);
        }

        await using (var insert = connection.CreateCommand())
        {
            insert.Transaction = transaction;
            insert.CommandText = """
                INSERT INTO document_revisions (project_id, asset_id, revision, format, content_hash, text, author_id, created_at)
                VALUES ($projectId, $assetId, $revision, $format, $contentHash, $text, $authorId, $createdAt);
                """;
            SqliteValues.Add(insert, "$projectId", projectId);
            SqliteValues.Add(insert, "$assetId", assetId);
            SqliteValues.Add(insert, "$revision", latest + 1);
            SqliteValues.Add(insert, "$format", format);
            SqliteValues.Add(insert, "$contentHash", contentHash);
            SqliteValues.Add(insert, "$text", text);
            SqliteValues.Add(insert, "$authorId", authorId);
            SqliteValues.Add(insert, "$createdAt", SqliteValues.FormatTime(now));
            await insert.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }

        await transaction.CommitAsync(cancellationToken).ConfigureAwait(false);
        return new DocumentAppendResult(true, latest + 1);
    }

    private static async Task<IReadOnlyList<DocumentRevisionRecord>> ReadAllAsync(SqliteCommand command, CancellationToken cancellationToken)
    {
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        var revisions = new List<DocumentRevisionRecord>();
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            revisions.Add(Read(reader));
        }

        return revisions;
    }

    private static DocumentRevisionRecord Read(SqliteDataReader reader) => new(
        reader.GetString(0),
        reader.GetString(1),
        reader.GetInt64(2),
        reader.GetString(3),
        reader.GetString(4),
        SqliteValues.GetOptionalString(reader, 5),
        SqliteValues.GetOptionalString(reader, 6),
        SqliteValues.ParseTime(reader.GetString(7)));
}
