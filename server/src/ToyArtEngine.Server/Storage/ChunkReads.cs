using Microsoft.Data.Sqlite;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Storage;

/// <summary>
/// The per-Chunk reads of Open World Chunk slots (M13 §11.2, §11.4): one Chunk's Edit Layer ops,
/// <c>edit_chunks</c> row and persistent Entities, and the Chunks a Game World has stored. Literal,
/// parameterized SQL only (S1). Reads only; the writer owns every write. The <c>edit_chunks</c> table
/// comes with migration 0004; before it exists the row is derived from the ops.
/// </summary>
/// <param name="database">The Game's database.</param>
internal sealed class ChunkReads(SqliteDatabase database)
{
    /// <summary>One Chunk's stored state.</summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The Chunk's ops, row, revision and Entities.</returns>
    public async Task<ChunkStoreData> LoadChunkAsync(string worldId, ChunkKey chunk, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        var ops = await ListOpsAsync(connection, worldId, chunk, cancellationToken).ConfigureAwait(false);
        var entities = await ListEntitiesAsync(connection, worldId, chunk, cancellationToken).ConfigureAwait(false);
        var row = await HasEditChunksAsync(connection, cancellationToken).ConfigureAwait(false)
            ? await ReadEditChunkAsync(connection, worldId, chunk, cancellationToken).ConfigureAwait(false)
            : null;
        return new ChunkStoreData(chunk, ops, row?.Info ?? ChunkStoreData.InfoOf(ops), row?.Revision ?? ChunkStoreData.FirstRevision, entities);
    }

    /// <summary>Every Chunk the Game World has stored ops, Entities or Critical Data for, with its row.</summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The Chunks with their info and revision, sorted by x, then z.</returns>
    public async Task<IReadOnlyList<(ChunkKey Chunk, EditChunkInfo Info, uint Revision)>> ListChunksAsync(string worldId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        var chunks = new SortedDictionary<(int X, int Z), (EditChunkInfo Info, uint Revision)>();
        await using (var command = connection.CreateCommand())
        {
            command.CommandText = """
                SELECT chunk_x, chunk_z, MAX(seq), COUNT(*) FROM edit_ops WHERE world_id = $worldId GROUP BY chunk_x, chunk_z;
                """;
            SqliteValues.Add(command, "$worldId", worldId);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
            while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            {
                chunks[(reader.GetInt32(0), reader.GetInt32(1))] = (new EditChunkInfo((uint)reader.GetInt64(2), 0, reader.GetInt32(3)), ChunkStoreData.FirstRevision);
            }
        }

        await using (var command = connection.CreateCommand())
        {
            command.CommandText = """
                SELECT DISTINCT chunk_x, chunk_z FROM critical_data WHERE world_id = $worldId
                UNION SELECT DISTINCT chunk_x, chunk_z FROM world_entities WHERE world_id = $worldId;
                """;
            SqliteValues.Add(command, "$worldId", worldId);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
            while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            {
                chunks.TryAdd((reader.GetInt32(0), reader.GetInt32(1)), (new EditChunkInfo(0, 0, 0), ChunkStoreData.FirstRevision));
            }
        }

        if (await HasEditChunksAsync(connection, cancellationToken).ConfigureAwait(false))
        {
            await using var command = connection.CreateCommand();
            command.CommandText = """
                SELECT chunk_x, chunk_z, last_seq, compacted_through, op_count, revision FROM edit_chunks WHERE world_id = $worldId;
                """;
            SqliteValues.Add(command, "$worldId", worldId);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
            while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            {
                chunks[(reader.GetInt32(0), reader.GetInt32(1))] =
                    (new EditChunkInfo((uint)reader.GetInt64(2), (uint)reader.GetInt64(3), reader.GetInt32(4)), (uint)reader.GetInt64(5));
            }
        }

        return [.. chunks.Select(entry => (new ChunkKey(entry.Key.X, entry.Key.Z), entry.Value.Info, entry.Value.Revision))];
    }

    private static async Task<IReadOnlyList<EditOperation>> ListOpsAsync(SqliteConnection connection, string worldId, ChunkKey chunk, CancellationToken cancellationToken)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT seq, kind, stable_id, prefab, x, y, z, qx, qy, qz, qw, components
            FROM edit_ops WHERE world_id = $worldId AND chunk_x = $chunkX AND chunk_z = $chunkZ ORDER BY seq;
            """;
        AddKey(command, worldId, chunk);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        var ops = new List<EditOperation>();
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            Vector3d? position = reader.IsDBNull(4) ? null : PersistedPosition.ToAbsolute(chunk, reader.GetDouble(4), reader.GetDouble(5), reader.GetDouble(6));
            QuaternionD? rotation = reader.IsDBNull(7) ? null : new QuaternionD(reader.GetDouble(7), reader.GetDouble(8), reader.GetDouble(9), reader.GetDouble(10));
            ops.Add(new EditOperation(
                chunk,
                (uint)reader.GetInt64(0),
                EditOpRepository.ParseKind(reader.GetString(1)),
                reader.GetString(2),
                reader.GetString(3),
                position,
                rotation,
                PersistenceBlobs.DecodeNamed((byte[])reader.GetValue(11))));
        }

        return ops;
    }

    private static async Task<IReadOnlyList<PersistedEntity>> ListEntitiesAsync(SqliteConnection connection, string worldId, ChunkKey chunk, CancellationToken cancellationToken)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT stable_id, prefab, x, y, z, qx, qy, qz, qw, components
            FROM world_entities WHERE world_id = $worldId AND chunk_x = $chunkX AND chunk_z = $chunkZ ORDER BY stable_id;
            """;
        AddKey(command, worldId, chunk);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        var entities = new List<PersistedEntity>();
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            entities.Add(new PersistedEntity(
                reader.GetString(0),
                reader.GetString(1),
                chunk,
                PersistedPosition.ToAbsolute(chunk, reader.GetDouble(2), reader.GetDouble(3), reader.GetDouble(4)),
                new QuaternionD(reader.GetDouble(5), reader.GetDouble(6), reader.GetDouble(7), reader.GetDouble(8)),
                PersistenceBlobs.DecodeNamed((byte[])reader.GetValue(9))));
        }

        return entities;
    }

    private static async Task<(EditChunkInfo Info, uint Revision)?> ReadEditChunkAsync(SqliteConnection connection, string worldId, ChunkKey chunk, CancellationToken cancellationToken)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT last_seq, compacted_through, op_count, revision FROM edit_chunks
            WHERE world_id = $worldId AND chunk_x = $chunkX AND chunk_z = $chunkZ;
            """;
        AddKey(command, worldId, chunk);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        if (!await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            return null;
        }

        return (new EditChunkInfo((uint)reader.GetInt64(0), (uint)reader.GetInt64(1), reader.GetInt32(2)), (uint)reader.GetInt64(3));
    }

    private static async Task<bool> HasEditChunksAsync(SqliteConnection connection, CancellationToken cancellationToken)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'edit_chunks';";
        return Convert.ToInt64(await command.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false), System.Globalization.CultureInfo.InvariantCulture) > 0;
    }

    private static void AddKey(SqliteCommand command, string worldId, ChunkKey chunk)
    {
        SqliteValues.Add(command, "$worldId", worldId);
        SqliteValues.Add(command, "$chunkX", chunk.X);
        SqliteValues.Add(command, "$chunkZ", chunk.Z);
    }
}
