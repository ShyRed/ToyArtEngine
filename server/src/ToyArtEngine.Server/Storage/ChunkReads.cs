using Microsoft.Data.Sqlite;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Storage;

/// <summary>
/// The Chunks a Game World has stored, for the map view (M13 §11.4, <c>IOpenWorlds.ChunksAsync</c>).
/// One Chunk's own load is <c>DatabaseWorldStore.LoadChunkAsync</c> (the Edit op, Entity and
/// <c>edit_chunks</c> repositories). Literal, parameterized SQL only (S1). Reads only; the writer owns
/// every write.
/// </summary>
/// <param name="database">The Game's database.</param>
internal sealed class ChunkReads(SqliteDatabase database)
{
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

    private static async Task<bool> HasEditChunksAsync(SqliteConnection connection, CancellationToken cancellationToken)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'edit_chunks';";
        return Convert.ToInt64(await command.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false), System.Globalization.CultureInfo.InvariantCulture) > 0;
    }
}
