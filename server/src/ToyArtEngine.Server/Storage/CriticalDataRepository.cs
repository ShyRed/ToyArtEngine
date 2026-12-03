using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Storage;

/// <summary>The primary key of one cached critical step output (M12 contract §6.1).</summary>
/// <param name="WorldId">The Game World id ("" without persistence).</param>
/// <param name="Chunk">The Chunk.</param>
/// <param name="Recipe">The Level Recipe's name.</param>
/// <param name="StepId">The critical step's id.</param>
internal sealed record CriticalDataKey(string WorldId, ChunkKey Chunk, string Recipe, string StepId);

/// <summary>One row of <c>critical_data</c>.</summary>
/// <param name="Key">The primary key.</param>
/// <param name="Generator">The Critical Generator's name.</param>
/// <param name="GeneratorVersion">Its Generator Version.</param>
/// <param name="Seed">The step seed.</param>
/// <param name="InputHash">The input hash (M12 contract §6.2).</param>
/// <param name="DataTag">The payload's Critical Data tag.</param>
/// <param name="Payload">The payload bytes.</param>
/// <param name="PayloadHash">Lower-case hex SHA-256 of the payload.</param>
/// <param name="CreatedAt">When the row was written.</param>
internal sealed record CriticalDataRow(
    CriticalDataKey Key,
    string Generator,
    int GeneratorVersion,
    uint Seed,
    string InputHash,
    int DataTag,
    byte[] Payload,
    string PayloadHash,
    DateTimeOffset CreatedAt);

/// <summary>
/// The Critical Data cache table <c>critical_data</c> (M12 contract §6.3, PROC-26). Literal,
/// parameterized SQL only (S1). Used by the generation workers on their own connections, never on a
/// Room thread (invariant 5).
/// </summary>
internal sealed class CriticalDataRepository(SqliteDatabase database)
{
    /// <summary>The row of <paramref name="key"/>, or null.</summary>
    /// <param name="key">The primary key.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The row, or null when there is none.</returns>
    public async Task<CriticalDataRow?> TryGetAsync(CriticalDataKey key, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(key);
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT generator, generator_version, seed, input_hash, data_tag, payload, payload_hash, created_at
            FROM critical_data
            WHERE world_id = $worldId AND chunk_x = $chunkX AND chunk_z = $chunkZ AND recipe = $recipe AND step_id = $stepId;
            """;
        AddKey(command, key);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        if (!await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            return null;
        }

        return new CriticalDataRow(
            key,
            reader.GetString(0),
            reader.GetInt32(1),
            (uint)reader.GetInt64(2),
            reader.GetString(3),
            reader.GetInt32(4),
            (byte[])reader.GetValue(5),
            reader.GetString(6),
            SqliteValues.ParseTime(reader.GetString(7)));
    }

    /// <summary>Inserts or replaces the row of its key.</summary>
    /// <param name="row">The row.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when the row is written.</returns>
    public async Task UpsertAsync(CriticalDataRow row, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(row);
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO critical_data (world_id, chunk_x, chunk_z, recipe, step_id, generator, generator_version, seed, input_hash, data_tag, payload, payload_hash, created_at)
            VALUES ($worldId, $chunkX, $chunkZ, $recipe, $stepId, $generator, $generatorVersion, $seed, $inputHash, $dataTag, $payload, $payloadHash, $createdAt)
            ON CONFLICT (world_id, chunk_x, chunk_z, recipe, step_id) DO UPDATE SET
              generator = excluded.generator, generator_version = excluded.generator_version, seed = excluded.seed,
              input_hash = excluded.input_hash, data_tag = excluded.data_tag, payload = excluded.payload,
              payload_hash = excluded.payload_hash, created_at = excluded.created_at;
            """;
        AddKey(command, row.Key);
        SqliteValues.Add(command, "$generator", row.Generator);
        SqliteValues.Add(command, "$generatorVersion", row.GeneratorVersion);
        SqliteValues.Add(command, "$seed", (long)row.Seed);
        SqliteValues.Add(command, "$inputHash", row.InputHash);
        SqliteValues.Add(command, "$dataTag", row.DataTag);
        SqliteValues.Add(command, "$payload", row.Payload);
        SqliteValues.Add(command, "$payloadHash", row.PayloadHash);
        SqliteValues.Add(command, "$createdAt", SqliteValues.FormatTime(row.CreatedAt));
        await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Deletes the rows of <paramref name="generator"/> with a version other than <paramref name="version"/>.</summary>
    /// <param name="generator">A registered Critical Generator's name.</param>
    /// <param name="version">Its current Generator Version.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns>The number of rows deleted.</returns>
    public async Task<int> DeleteStaleVersionsAsync(string generator, int version, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(generator);
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = "DELETE FROM critical_data WHERE generator = $generator AND generator_version <> $version;";
        SqliteValues.Add(command, "$generator", generator);
        SqliteValues.Add(command, "$version", version);
        return await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    /// <summary>The Generator Versions that have rows for <paramref name="generator"/> (M13 §14.1: the janitor keeps registered ones).</summary>
    /// <param name="generator">A Critical Generator's name.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The versions, ascending.</returns>
    public async Task<IReadOnlyList<int>> ListVersionsAsync(string generator, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(generator);
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT DISTINCT generator_version FROM critical_data WHERE generator = $generator ORDER BY generator_version;";
        SqliteValues.Add(command, "$generator", generator);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        var versions = new List<int>();
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            versions.Add(reader.GetInt32(0));
        }

        return versions;
    }

    /// <summary>Deletes the rows of one (Generator, version).</summary>
    /// <param name="generator">The Generator name.</param>
    /// <param name="version">The Generator Version.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns>The number of rows deleted.</returns>
    public async Task<int> DeleteVersionAsync(string generator, int version, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(generator);
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = "DELETE FROM critical_data WHERE generator = $generator AND generator_version = $version;";
        SqliteValues.Add(command, "$generator", generator);
        SqliteValues.Add(command, "$version", version);
        return await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    /// <summary>The number of rows, of one Generator or of all (tests and diagnostics).</summary>
    /// <param name="generator">A Generator name, or null for every row.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The row count.</returns>
    public async Task<long> CountAsync(string? generator, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT COUNT(*) FROM critical_data WHERE $generator IS NULL OR generator = $generator;";
        SqliteValues.Add(command, "$generator", generator);
        return (long)(await command.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) ?? 0L);
    }

    private static void AddKey(Microsoft.Data.Sqlite.SqliteCommand command, CriticalDataKey key)
    {
        SqliteValues.Add(command, "$worldId", key.WorldId);
        SqliteValues.Add(command, "$chunkX", key.Chunk.X);
        SqliteValues.Add(command, "$chunkZ", key.Chunk.Z);
        SqliteValues.Add(command, "$recipe", key.Recipe);
        SqliteValues.Add(command, "$stepId", key.StepId);
    }
}
