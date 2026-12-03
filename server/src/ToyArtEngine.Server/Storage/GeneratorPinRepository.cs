using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Storage;

/// <summary>One world pin (<c>world_generator_pins</c>): the Generator Version a critical step of a Game World uses.</summary>
/// <param name="StepId">The critical step id.</param>
/// <param name="Generator">The Critical Generator's name.</param>
/// <param name="Version">The pinned Generator Version.</param>
internal sealed record WorldGeneratorPin(string StepId, string Generator, int Version);

/// <summary>
/// Generator Version pins of Open Worlds (M13 contract §14.2, ADR 0090): one row per (Game World,
/// critical step) recorded at the first generation, and per-Chunk rows written by upgrades.
/// Literal, parameterized SQL only (S1).
/// </summary>
/// <param name="database">The Game's database.</param>
internal sealed class GeneratorPinRepository(SqliteDatabase database)
{
    /// <summary>Every world pin of a Game World, by step id.</summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The pins, sorted by step id.</returns>
    public async Task<IReadOnlyList<WorldGeneratorPin>> ListWorldAsync(string worldId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT step_id, generator, generator_version FROM world_generator_pins WHERE world_id = $worldId ORDER BY step_id;";
        SqliteValues.Add(command, "$worldId", worldId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        var pins = new List<WorldGeneratorPin>();
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            pins.Add(new WorldGeneratorPin(reader.GetString(0), reader.GetString(1), reader.GetInt32(2)));
        }

        return pins;
    }

    /// <summary>Records a world pin unless the step already has one (the first pin of a step is kept).</summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="pin">The pin.</param>
    /// <param name="createdAt">The write time.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>True when the pin was written; false when the step was pinned already.</returns>
    public async Task<bool> AddWorldPinAsync(string worldId, WorldGeneratorPin pin, DateTimeOffset createdAt, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(pin);
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO world_generator_pins (world_id, step_id, generator, generator_version, created_at)
            VALUES ($worldId, $stepId, $generator, $version, $createdAt)
            ON CONFLICT (world_id, step_id) DO NOTHING;
            """;
        SqliteValues.Add(command, "$worldId", worldId);
        SqliteValues.Add(command, "$stepId", pin.StepId);
        SqliteValues.Add(command, "$generator", pin.Generator);
        SqliteValues.Add(command, "$version", pin.Version);
        SqliteValues.Add(command, "$createdAt", SqliteValues.FormatTime(createdAt));
        return await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false) > 0;
    }

    /// <summary>The Chunk pins of one Chunk: step id → Generator Version.</summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The pins (empty when the Chunk was never upgraded).</returns>
    public async Task<IReadOnlyDictionary<string, int>> GetChunkPinsAsync(string worldId, ChunkKey chunk, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT step_id, generator_version FROM chunk_generator_pins
            WHERE world_id = $worldId AND chunk_x = $chunkX AND chunk_z = $chunkZ ORDER BY step_id;
            """;
        SqliteValues.Add(command, "$worldId", worldId);
        SqliteValues.Add(command, "$chunkX", chunk.X);
        SqliteValues.Add(command, "$chunkZ", chunk.Z);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        var pins = new Dictionary<string, int>(StringComparer.Ordinal);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            pins[reader.GetString(0)] = reader.GetInt32(1);
        }

        return pins;
    }

    /// <summary>Sets one Chunk pin (an upgrade, M13 §14.3), replacing an older one.</summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="stepId">The critical step id.</param>
    /// <param name="version">The Generator Version.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The write.</returns>
    public async Task SetChunkPinAsync(string worldId, ChunkKey chunk, string stepId, int version, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO chunk_generator_pins (world_id, chunk_x, chunk_z, step_id, generator_version)
            VALUES ($worldId, $chunkX, $chunkZ, $stepId, $version)
            ON CONFLICT (world_id, chunk_x, chunk_z, step_id) DO UPDATE SET generator_version = excluded.generator_version;
            """;
        SqliteValues.Add(command, "$worldId", worldId);
        SqliteValues.Add(command, "$chunkX", chunk.X);
        SqliteValues.Add(command, "$chunkZ", chunk.Z);
        SqliteValues.Add(command, "$stepId", stepId);
        SqliteValues.Add(command, "$version", version);
        await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Every Chunk that has a Chunk pin or a cached Critical Data row in the Game World (an upgrade of "every generated Chunk").</summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The Chunks, ordered by x, then z.</returns>
    public async Task<IReadOnlyList<ChunkKey>> ListGeneratedChunksAsync(string worldId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT chunk_x, chunk_z FROM critical_data WHERE world_id = $worldId
            UNION SELECT chunk_x, chunk_z FROM chunk_generator_pins WHERE world_id = $worldId
            UNION SELECT chunk_x, chunk_z FROM edit_chunks WHERE world_id = $worldId
            ORDER BY 1, 2;
            """;
        SqliteValues.Add(command, "$worldId", worldId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        var chunks = new List<ChunkKey>();
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            chunks.Add(new ChunkKey(reader.GetInt32(0), reader.GetInt32(1)));
        }

        return chunks;
    }
}
