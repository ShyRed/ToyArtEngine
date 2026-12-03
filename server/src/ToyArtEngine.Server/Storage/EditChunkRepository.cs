using Microsoft.Data.Sqlite;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Storage;

/// <summary>One <c>edit_chunks</c> row (M13 contract §13.6): a Chunk's Edit Layer state and Critical Data revision.</summary>
/// <param name="Chunk">The Chunk.</param>
/// <param name="LastSeq">The last sequence number handed out (0 = no ops).</param>
/// <param name="CompactedThrough">The last folded sequence number (0 = never compacted).</param>
/// <param name="OpCount">Ops stored for the Chunk.</param>
/// <param name="Revision">The Critical Data revision (1 unless upgraded).</param>
internal sealed record EditChunkRow(ChunkKey Chunk, uint LastSeq, uint CompactedThrough, int OpCount, uint Revision);

/// <summary>
/// Per-Chunk Edit Layer state of Game Worlds (<c>edit_chunks</c>, M13 contract §13.5, §13.6, §14.3).
/// Literal, parameterized SQL only (S1). The transaction methods run inside the persistence writer's
/// transaction; the others open their own connection.
/// </summary>
/// <param name="database">The Game's database.</param>
internal sealed class EditChunkRepository(SqliteDatabase database)
{
    /// <summary>The row of one Chunk, or null when it has none.</summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The row.</returns>
    public async Task<EditChunkRow?> GetAsync(string worldId, ChunkKey chunk, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT chunk_x, chunk_z, last_seq, compacted_through, op_count, revision
            FROM edit_chunks WHERE world_id = $worldId AND chunk_x = $chunkX AND chunk_z = $chunkZ;
            """;
        SqliteValues.Add(command, "$worldId", worldId);
        SqliteValues.Add(command, "$chunkX", chunk.X);
        SqliteValues.Add(command, "$chunkZ", chunk.Z);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        return await reader.ReadAsync(cancellationToken).ConfigureAwait(false) ? Read(reader) : null;
    }

    /// <summary>Every row of a Game World, ordered by Chunk (x, then z).</summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The rows.</returns>
    public async Task<IReadOnlyList<EditChunkRow>> ListAsync(string worldId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT chunk_x, chunk_z, last_seq, compacted_through, op_count, revision
            FROM edit_chunks WHERE world_id = $worldId ORDER BY chunk_x, chunk_z;
            """;
        SqliteValues.Add(command, "$worldId", worldId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        var rows = new List<EditChunkRow>();
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            rows.Add(Read(reader));
        }

        return rows;
    }

    /// <summary>
    /// Increments a Chunk's Critical Data revision (an upgrade, M13 §14.3), creating its row with
    /// revision 2 when it has none.
    /// </summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="updatedAt">The write time.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The new revision.</returns>
    public async Task<uint> BumpRevisionAsync(string worldId, ChunkKey chunk, DateTimeOffset updatedAt, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO edit_chunks (world_id, chunk_x, chunk_z, last_seq, compacted_through, op_count, revision, updated_at)
            VALUES ($worldId, $chunkX, $chunkZ, 0, 0, 0, 2, $updatedAt)
            ON CONFLICT (world_id, chunk_x, chunk_z) DO UPDATE SET revision = revision + 1, updated_at = excluded.updated_at
            RETURNING revision;
            """;
        SqliteValues.Add(command, "$worldId", worldId);
        SqliteValues.Add(command, "$chunkX", chunk.X);
        SqliteValues.Add(command, "$chunkZ", chunk.Z);
        SqliteValues.Add(command, "$updatedAt", SqliteValues.FormatTime(updatedAt));
        return (uint)(long)(await command.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) ?? 1L);
    }

    /// <summary>
    /// Moves a Chunk's <c>last_seq</c> on to at least <paramref name="lastSeq"/> (a Chunk's first load
    /// in a Room reserves seqs, M13 §13.5), creating its row when it has none; never moves it back.
    /// </summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="lastSeq">The reserved last seq.</param>
    /// <param name="updatedAt">The write time.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The stored last seq after the write.</returns>
    public async Task<uint> ReserveSeqsAsync(string worldId, ChunkKey chunk, uint lastSeq, DateTimeOffset updatedAt, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO edit_chunks (world_id, chunk_x, chunk_z, last_seq, compacted_through, op_count, revision, updated_at)
            VALUES ($worldId, $chunkX, $chunkZ, $lastSeq, 0,
              (SELECT COUNT(*) FROM edit_ops WHERE world_id = $worldId AND chunk_x = $chunkX AND chunk_z = $chunkZ), 1, $updatedAt)
            ON CONFLICT (world_id, chunk_x, chunk_z) DO UPDATE SET
              last_seq = MAX(edit_chunks.last_seq, excluded.last_seq), updated_at = excluded.updated_at
            RETURNING last_seq;
            """;
        SqliteValues.Add(command, "$worldId", worldId);
        SqliteValues.Add(command, "$chunkX", chunk.X);
        SqliteValues.Add(command, "$chunkZ", chunk.Z);
        SqliteValues.Add(command, "$lastSeq", (long)lastSeq);
        SqliteValues.Add(command, "$updatedAt", SqliteValues.FormatTime(updatedAt));
        return (uint)(long)(await command.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) ?? (long)lastSeq);
    }

    /// <summary>
    /// Records a Chunk's Edit Layer state after ops were written: <c>last_seq</c> never goes back,
    /// <c>compacted_through</c> takes <paramref name="compactedThrough"/> when given, and
    /// <c>op_count</c> is recounted from <c>edit_ops</c>. The revision is kept (1 for a new row).
    /// </summary>
    /// <param name="transaction">The writer's open transaction.</param>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="lastSeq">The Chunk's last sequence number.</param>
    /// <param name="compactedThrough">The new last folded seq, or null to keep the stored one.</param>
    /// <param name="updatedAt">The write time.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The write.</returns>
    public static async Task RecordAsync(
        SqliteTransaction transaction, string worldId, ChunkKey chunk, uint lastSeq, uint? compactedThrough, DateTimeOffset updatedAt, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(transaction);
        await using var command = transaction.Connection!.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT INTO edit_chunks (world_id, chunk_x, chunk_z, last_seq, compacted_through, op_count, revision, updated_at)
            VALUES ($worldId, $chunkX, $chunkZ, $lastSeq, COALESCE($compactedThrough, 0),
              (SELECT COUNT(*) FROM edit_ops WHERE world_id = $worldId AND chunk_x = $chunkX AND chunk_z = $chunkZ), 1, $updatedAt)
            ON CONFLICT (world_id, chunk_x, chunk_z) DO UPDATE SET
              last_seq = MAX(edit_chunks.last_seq, excluded.last_seq),
              compacted_through = COALESCE($compactedThrough, edit_chunks.compacted_through),
              op_count = excluded.op_count,
              updated_at = excluded.updated_at;
            """;
        SqliteValues.Add(command, "$worldId", worldId);
        SqliteValues.Add(command, "$chunkX", chunk.X);
        SqliteValues.Add(command, "$chunkZ", chunk.Z);
        SqliteValues.Add(command, "$lastSeq", (long)lastSeq);
        SqliteValues.Add(command, "$compactedThrough", compactedThrough is { } through ? (long)through : null);
        SqliteValues.Add(command, "$updatedAt", SqliteValues.FormatTime(updatedAt));
        await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    private static EditChunkRow Read(SqliteDataReader reader) => new(
        new ChunkKey(reader.GetInt32(0), reader.GetInt32(1)),
        (uint)reader.GetInt64(2),
        (uint)reader.GetInt64(3),
        reader.GetInt32(4),
        (uint)reader.GetInt64(5));
}
