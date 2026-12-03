using Microsoft.Data.Sqlite;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Storage;

/// <summary>
/// Persisted networked Entity states of Game Worlds (<c>world_entities</c>, M10 contract §10.2).
/// Literal, parameterized SQL only (S1). Writes run inside the persistence writer's transaction.
/// </summary>
internal sealed class WorldEntityRepository(SqliteDatabase database)
{
    /// <summary>Every persisted Entity of a Game World, ordered by Stable ID.</summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The Entity states.</returns>
    public async Task<IReadOnlyList<PersistedEntity>> ListAsync(string worldId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT stable_id, prefab, chunk_x, chunk_z, x, y, z, qx, qy, qz, qw, components
            FROM world_entities WHERE world_id = $worldId ORDER BY stable_id;
            """;
        SqliteValues.Add(command, "$worldId", worldId);
        return await ReadEntitiesAsync(command, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>The persisted Entities stored in one Chunk, ordered by Stable ID (an Open World Chunk slot load, M13 §11.2).</summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The Entity states.</returns>
    public async Task<IReadOnlyList<PersistedEntity>> ListChunkAsync(string worldId, ChunkKey chunk, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT stable_id, prefab, chunk_x, chunk_z, x, y, z, qx, qy, qz, qw, components
            FROM world_entities WHERE world_id = $worldId AND chunk_x = $chunkX AND chunk_z = $chunkZ ORDER BY stable_id;
            """;
        SqliteValues.Add(command, "$worldId", worldId);
        SqliteValues.Add(command, "$chunkX", chunk.X);
        SqliteValues.Add(command, "$chunkZ", chunk.Z);
        return await ReadEntitiesAsync(command, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// The persisted states of <paramref name="stableIds"/>, wherever they are filed (an Open World
    /// Chunk load reads the Entities homed in its Chunk, M13 §11.2), ordered by Stable ID.
    /// </summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="stableIds">The Stable IDs.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The states that exist.</returns>
    public async Task<IReadOnlyList<PersistedEntity>> ListByStableIdsAsync(string worldId, IReadOnlyCollection<string> stableIds, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(stableIds);
        if (stableIds.Count == 0)
        {
            return [];
        }

        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT stable_id, prefab, chunk_x, chunk_z, x, y, z, qx, qy, qz, qw, components
            FROM world_entities WHERE world_id = $worldId AND stable_id IN (SELECT value FROM json_each($stableIds)) ORDER BY stable_id;
            """;
        SqliteValues.Add(command, "$worldId", worldId);
        SqliteValues.Add(command, "$stableIds", JsonArray(stableIds));
        return await ReadEntitiesAsync(command, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>A JSON array of strings (one parameter for <c>json_each</c>, no SQL built from values).</summary>
    private static string JsonArray(IEnumerable<string> values)
    {
        var buffer = new System.Buffers.ArrayBufferWriter<byte>();
        using (var writer = new System.Text.Json.Utf8JsonWriter(buffer))
        {
            writer.WriteStartArray();
            foreach (var value in values)
            {
                writer.WriteStringValue(value);
            }

            writer.WriteEndArray();
        }

        return System.Text.Encoding.UTF8.GetString(buffer.WrittenSpan);
    }

    private static async Task<IReadOnlyList<PersistedEntity>> ReadEntitiesAsync(SqliteCommand command, CancellationToken cancellationToken)
    {
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        var entities = new List<PersistedEntity>();
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            var chunk = new ChunkKey(reader.GetInt32(2), reader.GetInt32(3));
            entities.Add(new PersistedEntity(
                reader.GetString(0),
                reader.GetString(1),
                chunk,
                PersistedPosition.ToAbsolute(chunk, reader.GetDouble(4), reader.GetDouble(5), reader.GetDouble(6)),
                new QuaternionD(reader.GetDouble(7), reader.GetDouble(8), reader.GetDouble(9), reader.GetDouble(10)),
                PersistenceBlobs.DecodeNamed((byte[])reader.GetValue(11))));
        }

        return entities;
    }

    /// <summary>Inserts or replaces one Entity state (last write wins, ADR 0075).</summary>
    /// <param name="transaction">The writer's open transaction.</param>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="entity">The state.</param>
    /// <param name="updatedAt">The write time.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The write.</returns>
    public static async Task UpsertAsync(SqliteTransaction transaction, string worldId, PersistedEntity entity, DateTimeOffset updatedAt, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(transaction);
        ArgumentNullException.ThrowIfNull(entity);
        var (x, y, z) = PersistedPosition.ToLocal(entity.Chunk, entity.Position);
        await using var command = transaction.Connection!.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT INTO world_entities (world_id, stable_id, prefab, chunk_x, chunk_z, x, y, z, qx, qy, qz, qw, components, updated_at)
            VALUES ($worldId, $stableId, $prefab, $chunkX, $chunkZ, $x, $y, $z, $qx, $qy, $qz, $qw, $components, $updatedAt)
            ON CONFLICT (world_id, stable_id) DO UPDATE SET
              prefab = excluded.prefab, chunk_x = excluded.chunk_x, chunk_z = excluded.chunk_z,
              x = excluded.x, y = excluded.y, z = excluded.z,
              qx = excluded.qx, qy = excluded.qy, qz = excluded.qz, qw = excluded.qw,
              components = excluded.components, updated_at = excluded.updated_at;
            """;
        SqliteValues.Add(command, "$worldId", worldId);
        SqliteValues.Add(command, "$stableId", entity.StableId);
        SqliteValues.Add(command, "$prefab", entity.Prefab);
        SqliteValues.Add(command, "$chunkX", entity.Chunk.X);
        SqliteValues.Add(command, "$chunkZ", entity.Chunk.Z);
        SqliteValues.Add(command, "$x", x);
        SqliteValues.Add(command, "$y", y);
        SqliteValues.Add(command, "$z", z);
        SqliteValues.Add(command, "$qx", entity.Rotation.X);
        SqliteValues.Add(command, "$qy", entity.Rotation.Y);
        SqliteValues.Add(command, "$qz", entity.Rotation.Z);
        SqliteValues.Add(command, "$qw", entity.Rotation.W);
        SqliteValues.Add(command, "$components", PersistenceBlobs.EncodeNamed(entity.Components));
        SqliteValues.Add(command, "$updatedAt", SqliteValues.FormatTime(updatedAt));
        await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Deletes one Entity state (its Entity was removed by an Edit op).</summary>
    /// <param name="transaction">The writer's open transaction.</param>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="stableId">The Stable ID.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The write.</returns>
    public static async Task DeleteAsync(SqliteTransaction transaction, string worldId, string stableId, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(transaction);
        await using var command = transaction.Connection!.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = "DELETE FROM world_entities WHERE world_id = $worldId AND stable_id = $stableId;";
        SqliteValues.Add(command, "$worldId", worldId);
        SqliteValues.Add(command, "$stableId", stableId);
        await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }
}
