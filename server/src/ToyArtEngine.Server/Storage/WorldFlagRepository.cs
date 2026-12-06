using Microsoft.Data.Sqlite;

namespace ToyArtEngine.Server.Storage;

/// <summary>
/// World-scope Flags of Game Worlds (<c>world_flags</c>, migration 0006, M16 contract §18.4).
/// Literal, parameterized SQL only (S1). Writes run inside the persistence writer's transaction.
/// </summary>
/// <param name="database">The Game's database.</param>
internal sealed class WorldFlagRepository(SqliteDatabase database)
{
    /// <summary>Every Flag of a Game World by name.</summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The Flags.</returns>
    public async Task<IReadOnlyDictionary<string, int>> ListAsync(string worldId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT name, value FROM world_flags WHERE world_id = $worldId ORDER BY name;";
        SqliteValues.Add(command, "$worldId", worldId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        var flags = new SortedDictionary<string, int>(StringComparer.Ordinal);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            flags[reader.GetString(0)] = (int)Math.Clamp(reader.GetInt64(1), int.MinValue, int.MaxValue);
        }

        return flags;
    }

    /// <summary>Inserts or replaces one Flag (last write wins, ADR 0075).</summary>
    /// <param name="transaction">The writer's open transaction.</param>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="name">The Flag name.</param>
    /// <param name="value">The value.</param>
    /// <param name="updatedAt">The write time.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The write.</returns>
    public static async Task UpsertAsync(SqliteTransaction transaction, string worldId, string name, int value, DateTimeOffset updatedAt, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(transaction);
        await using var command = transaction.Connection!.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT INTO world_flags (world_id, name, value, updated_at) VALUES ($worldId, $name, $value, $updatedAt)
            ON CONFLICT (world_id, name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;
            """;
        SqliteValues.Add(command, "$worldId", worldId);
        SqliteValues.Add(command, "$name", name);
        SqliteValues.Add(command, "$value", value);
        SqliteValues.Add(command, "$updatedAt", SqliteValues.FormatTime(updatedAt));
        await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }
}
