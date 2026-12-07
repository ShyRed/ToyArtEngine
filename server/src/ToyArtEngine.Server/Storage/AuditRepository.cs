
namespace ToyArtEngine.Server.Storage;

/// <summary>A row of <c>audit_log</c> (M17 contract §9.1).</summary>
/// <param name="Id">The row id (ascending with time).</param>
/// <param name="At">When, as stored: ISO 8601 UTC (<c>"O"</c>).</param>
/// <param name="ActorId">The Account id; null for <c>system</c> and Admin API Keys.</param>
/// <param name="ActorName">Username or display name, <c>system</c>, or <c>key:&lt;name&gt;</c>.</param>
/// <param name="Action">The action (<see cref="Audit.AuditActions"/>).</param>
/// <param name="Target">Account id, asset id, room id, backup name, … or <c>''</c>.</param>
/// <param name="Details">A canonical JSON object.</param>
/// <param name="Ip">The remote IP after forwarded headers; null for <c>system</c>.</param>
internal sealed record AuditRecord(long Id, string At, string? ActorId, string ActorName, string Action, string Target, string Details, string? Ip);

/// <summary>The <c>audit_log</c> table (M17 contract §9). Literal, parameterized SQL only (M06 S1).</summary>
/// <param name="database">The Game's database.</param>
internal sealed class AuditRepository(SqliteDatabase database)
{
    /// <summary>Inserts one entry; its id is assigned by the table.</summary>
    /// <param name="entry">The entry (its <see cref="AuditRecord.Id"/> is ignored).</param>
    /// <param name="cancellationToken">Aborts the insert.</param>
    /// <returns>The new row id.</returns>
    public async Task<long> InsertAsync(AuditRecord entry, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(entry);
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO audit_log (at, actor_id, actor_name, action, target, details, ip)
            VALUES ($at, $actorId, $actorName, $action, $target, $details, $ip)
            RETURNING id;
            """;
        SqliteValues.Add(command, "$at", entry.At);
        SqliteValues.Add(command, "$actorId", entry.ActorId);
        SqliteValues.Add(command, "$actorName", entry.ActorName);
        SqliteValues.Add(command, "$action", entry.Action);
        SqliteValues.Add(command, "$target", entry.Target);
        SqliteValues.Add(command, "$details", entry.Details);
        SqliteValues.Add(command, "$ip", entry.Ip);
        return (long)(await command.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false))!;
    }

    /// <summary>
    /// A page of entries, newest first: at most <paramref name="limit"/> entries with an id below
    /// <paramref name="before"/> (when given) whose action equals <paramref name="action"/> or, when
    /// it ends in <c>.</c>, starts with it.
    /// </summary>
    /// <param name="limit">The page size (the caller checks 1–500).</param>
    /// <param name="before">Only entries with smaller ids, or null.</param>
    /// <param name="action">An exact action, a prefix ending in <c>.</c>, or null for every action.</param>
    /// <param name="cancellationToken">Aborts the query.</param>
    /// <returns>Up to <paramref name="limit"/> + 1 entries; the extra one only says that more exist.</returns>
    public async Task<IReadOnlyList<AuditRecord>> ListAsync(int limit, long? before, string? action, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        var prefix = action is not null && action.EndsWith('.');
        command.CommandText = """
            SELECT id, at, actor_id, actor_name, action, target, details, ip FROM audit_log
            WHERE ($before IS NULL OR id < $before)
              AND ($action IS NULL
                   OR ($prefix = 0 AND action = $action)
                   OR ($prefix = 1 AND substr(action, 1, length($action)) = $action))
            ORDER BY id DESC
            LIMIT $limit;
            """;
        SqliteValues.Add(command, "$before", before);
        SqliteValues.Add(command, "$action", action);
        SqliteValues.Add(command, "$prefix", prefix ? 1 : 0);
        SqliteValues.Add(command, "$limit", limit + 1);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        var entries = new List<AuditRecord>();
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            entries.Add(new AuditRecord(
                reader.GetInt64(0),
                reader.GetString(1),
                SqliteValues.GetOptionalString(reader, 2),
                reader.GetString(3),
                reader.GetString(4),
                reader.GetString(5),
                reader.GetString(6),
                SqliteValues.GetOptionalString(reader, 7)));
        }

        return entries;
    }

    /// <summary>Deletes the entries written before <paramref name="cutoff"/>.</summary>
    /// <param name="cutoff">The oldest time that is kept.</param>
    /// <param name="cancellationToken">Aborts the delete.</param>
    /// <returns>The number of deleted entries.</returns>
    public async Task<int> PruneAsync(DateTimeOffset cutoff, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = "DELETE FROM audit_log WHERE at < $cutoff;";
        SqliteValues.Add(command, "$cutoff", SqliteValues.FormatTime(cutoff));
        return await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }
}
