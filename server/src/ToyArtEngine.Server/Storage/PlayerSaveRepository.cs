using Microsoft.Data.Sqlite;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Storage;

/// <summary>
/// Player saves per Account and Game World (<c>player_saves</c>, M10 contract §10.2, §10.5, WLD-06).
/// Literal, parameterized SQL only (S1). Writes run inside the persistence writer's transaction.
/// </summary>
internal sealed class PlayerSaveRepository(SqliteDatabase database)
{
    /// <summary>The save of (<paramref name="accountId"/>, <paramref name="worldId"/>), or null.</summary>
    /// <param name="accountId">The Account.</param>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The save, or null when there is none.</returns>
    public async Task<PlayerSave?> GetAsync(string accountId, string worldId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT level, chunk_x, chunk_z, x, y, z, qx, qy, qz, qw, inventory, data
            FROM player_saves WHERE account_id = $accountId AND world_id = $worldId;
            """;
        SqliteValues.Add(command, "$accountId", accountId);
        SqliteValues.Add(command, "$worldId", worldId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        if (!await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            return null;
        }

        var chunk = new ChunkKey(reader.GetInt32(1), reader.GetInt32(2));
        return new PlayerSave(
            accountId,
            worldId,
            reader.GetString(0),
            PersistedPosition.ToAbsolute(chunk, reader.GetDouble(3), reader.GetDouble(4), reader.GetDouble(5)),
            new QuaternionD(reader.GetDouble(6), reader.GetDouble(7), reader.GetDouble(8), reader.GetDouble(9)),
            PersistenceBlobs.DecodeInventory((byte[])reader.GetValue(10)),
            PersistenceBlobs.DecodeNamed((byte[])reader.GetValue(11)));
    }

    /// <summary>
    /// Inserts or replaces a save. A save of an Account that no longer exists (a removed guest) is
    /// skipped instead of failing the writer's whole batch on the foreign key.
    /// </summary>
    /// <param name="transaction">The writer's open transaction.</param>
    /// <param name="save">The save.</param>
    /// <param name="updatedAt">The write time.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>True when written, false when the Account is gone.</returns>
    public static async Task<bool> UpsertAsync(SqliteTransaction transaction, PlayerSave save, DateTimeOffset updatedAt, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(transaction);
        ArgumentNullException.ThrowIfNull(save);
        var chunk = ChunkKey.FromPosition(save.Position.X, save.Position.Z);
        var (x, y, z) = PersistedPosition.ToLocal(chunk, save.Position);
        await using var command = transaction.Connection!.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT INTO player_saves (account_id, world_id, level, chunk_x, chunk_z, x, y, z, qx, qy, qz, qw, inventory, data, updated_at)
            SELECT $accountId, $worldId, $level, $chunkX, $chunkZ, $x, $y, $z, $qx, $qy, $qz, $qw, $inventory, $data, $updatedAt
            WHERE EXISTS (SELECT 1 FROM accounts WHERE id = $accountId)
            ON CONFLICT (account_id, world_id) DO UPDATE SET
              level = excluded.level, chunk_x = excluded.chunk_x, chunk_z = excluded.chunk_z,
              x = excluded.x, y = excluded.y, z = excluded.z,
              qx = excluded.qx, qy = excluded.qy, qz = excluded.qz, qw = excluded.qw,
              inventory = excluded.inventory, data = excluded.data, updated_at = excluded.updated_at;
            """;
        SqliteValues.Add(command, "$accountId", save.AccountId);
        SqliteValues.Add(command, "$worldId", save.WorldId);
        SqliteValues.Add(command, "$level", save.Level);
        SqliteValues.Add(command, "$chunkX", chunk.X);
        SqliteValues.Add(command, "$chunkZ", chunk.Z);
        SqliteValues.Add(command, "$x", x);
        SqliteValues.Add(command, "$y", y);
        SqliteValues.Add(command, "$z", z);
        SqliteValues.Add(command, "$qx", save.Rotation.X);
        SqliteValues.Add(command, "$qy", save.Rotation.Y);
        SqliteValues.Add(command, "$qz", save.Rotation.Z);
        SqliteValues.Add(command, "$qw", save.Rotation.W);
        SqliteValues.Add(command, "$inventory", PersistenceBlobs.EncodeInventory(save.Inventory));
        SqliteValues.Add(command, "$data", PersistenceBlobs.EncodeNamed(save.Data));
        SqliteValues.Add(command, "$updatedAt", SqliteValues.FormatTime(updatedAt));
        return await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false) > 0;
    }
}
