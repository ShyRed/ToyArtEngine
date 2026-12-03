using Microsoft.Data.Sqlite;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Storage;

/// <summary>
/// The Edit Layers of Game Worlds (<c>edit_ops</c>, M10 contract §10.2, §10.4, PROC-27): per-Chunk,
/// sequenced op lists. Terrain and Kit Piece payloads travel in <c>components</c> under the reserved
/// names of <see cref="EditOpPayloads"/> (M13 §13.6). Literal, parameterized SQL only (S1). Writes
/// run inside the persistence writer's transaction.
/// </summary>
internal sealed class EditOpRepository(SqliteDatabase database)
{
    /// <summary>Every op of a Game World in Chunk, then seq order.</summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The ops.</returns>
    public async Task<IReadOnlyList<EditOperation>> ListAsync(string worldId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT chunk_x, chunk_z, seq, kind, stable_id, prefab, x, y, z, qx, qy, qz, qw, components
            FROM edit_ops WHERE world_id = $worldId ORDER BY chunk_x, chunk_z, seq;
            """;
        SqliteValues.Add(command, "$worldId", worldId);
        return await ReadOpsAsync(command, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>The ops of one Chunk in seq order (an Open World Chunk slot load, M13 §11.2).</summary>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The ops.</returns>
    public async Task<IReadOnlyList<EditOperation>> ListChunkAsync(string worldId, ChunkKey chunk, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT chunk_x, chunk_z, seq, kind, stable_id, prefab, x, y, z, qx, qy, qz, qw, components
            FROM edit_ops WHERE world_id = $worldId AND chunk_x = $chunkX AND chunk_z = $chunkZ ORDER BY seq;
            """;
        SqliteValues.Add(command, "$worldId", worldId);
        SqliteValues.Add(command, "$chunkX", chunk.X);
        SqliteValues.Add(command, "$chunkZ", chunk.Z);
        return await ReadOpsAsync(command, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// Stores one op. With <paramref name="replace"/> an op with the same (Game World, Chunk, seq) is
    /// replaced: two Rooms of one Level share the Game World, and per record the last flush wins (ADR
    /// 0075). Without it (an Open World Room, the only writer of its Game World) such an op fails the
    /// write, so a reused seq never silently overwrites a stored op (M13 §11.2).
    /// </summary>
    /// <param name="transaction">The writer's open transaction.</param>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="op">The op.</param>
    /// <param name="createdAt">The write time.</param>
    /// <param name="replace">Replace an op stored with the same seq; false: fail.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The write.</returns>
    /// <exception cref="SqliteException">A stored op has the seq and <paramref name="replace"/> is false.</exception>
    public static async Task InsertAsync(
        SqliteTransaction transaction, string worldId, EditOperation op, DateTimeOffset createdAt, bool replace, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(transaction);
        ArgumentNullException.ThrowIfNull(op);
        (double X, double Y, double Z)? local = op.Position is { } position ? PersistedPosition.ToLocal(op.Chunk, position) : null;
        await using var command = transaction.Connection!.CreateCommand();
        command.Transaction = transaction;
        if (replace)
        {
            command.CommandText = """
                INSERT INTO edit_ops (world_id, chunk_x, chunk_z, seq, kind, stable_id, prefab, x, y, z, qx, qy, qz, qw, components, author_account_id, created_at)
                VALUES ($worldId, $chunkX, $chunkZ, $seq, $kind, $stableId, $prefab, $x, $y, $z, $qx, $qy, $qz, $qw, $components, NULL, $createdAt)
                ON CONFLICT (world_id, chunk_x, chunk_z, seq) DO UPDATE SET
                  kind = excluded.kind, stable_id = excluded.stable_id, prefab = excluded.prefab,
                  x = excluded.x, y = excluded.y, z = excluded.z,
                  qx = excluded.qx, qy = excluded.qy, qz = excluded.qz, qw = excluded.qw,
                  components = excluded.components, created_at = excluded.created_at;
                """;
        }
        else
        {
            command.CommandText = """
                INSERT INTO edit_ops (world_id, chunk_x, chunk_z, seq, kind, stable_id, prefab, x, y, z, qx, qy, qz, qw, components, author_account_id, created_at)
                VALUES ($worldId, $chunkX, $chunkZ, $seq, $kind, $stableId, $prefab, $x, $y, $z, $qx, $qy, $qz, $qw, $components, NULL, $createdAt);
                """;
        }

        SqliteValues.Add(command, "$worldId", worldId);
        SqliteValues.Add(command, "$chunkX", op.Chunk.X);
        SqliteValues.Add(command, "$chunkZ", op.Chunk.Z);
        SqliteValues.Add(command, "$seq", (long)op.Seq);
        SqliteValues.Add(command, "$kind", FormatKind(op.Kind));
        SqliteValues.Add(command, "$stableId", op.StableId);
        SqliteValues.Add(command, "$prefab", op.Prefab);
        SqliteValues.Add(command, "$x", local?.X);
        SqliteValues.Add(command, "$y", local?.Y);
        SqliteValues.Add(command, "$z", local?.Z);
        SqliteValues.Add(command, "$qx", op.Rotation?.X);
        SqliteValues.Add(command, "$qy", op.Rotation?.Y);
        SqliteValues.Add(command, "$qz", op.Rotation?.Z);
        SqliteValues.Add(command, "$qw", op.Rotation?.W);
        SqliteValues.Add(command, "$components", PersistenceBlobs.EncodeNamed(EditOpPayloads.ToStored(op)));
        SqliteValues.Add(command, "$createdAt", SqliteValues.FormatTime(createdAt));
        await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// Replaces every stored op of one Chunk with <paramref name="ops"/> (a compacted layer, M13
    /// §13.5, ADR 0089), inside the writer's transaction so the Chunk never has half a layer.
    /// </summary>
    /// <param name="transaction">The writer's open transaction.</param>
    /// <param name="worldId">The Game World id.</param>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="ops">The Chunk's whole layer in seq order.</param>
    /// <param name="createdAt">The write time.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The write.</returns>
    public static async Task ReplaceChunkAsync(
        SqliteTransaction transaction, string worldId, ChunkKey chunk, IReadOnlyList<EditOperation> ops, DateTimeOffset createdAt, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(transaction);
        ArgumentNullException.ThrowIfNull(ops);
        await using (var command = transaction.Connection!.CreateCommand())
        {
            command.Transaction = transaction;
            command.CommandText = "DELETE FROM edit_ops WHERE world_id = $worldId AND chunk_x = $chunkX AND chunk_z = $chunkZ;";
            SqliteValues.Add(command, "$worldId", worldId);
            SqliteValues.Add(command, "$chunkX", chunk.X);
            SqliteValues.Add(command, "$chunkZ", chunk.Z);
            await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }

        foreach (var op in ops)
        {
            if (op.Chunk != chunk)
            {
                throw new ArgumentException($"The op {op.Seq} belongs to Chunk {op.Chunk}, not {chunk}.", nameof(ops));
            }

            await InsertAsync(transaction, worldId, op, createdAt, replace: true, cancellationToken).ConfigureAwait(false);
        }
    }

    /// <summary>The stored text of an op kind (the <c>kind</c> CHECK constraint's values).</summary>
    /// <param name="kind">The kind.</param>
    /// <returns>The text.</returns>
    public static string FormatKind(EditOpKind kind) => kind switch
    {
        EditOpKind.Place => "place",
        EditOpKind.Remove => "remove",
        EditOpKind.Modify => "modify",
        EditOpKind.Terrain => "terrain",
        EditOpKind.KitPiece => "kitPiece",
        _ => throw new ArgumentOutOfRangeException(nameof(kind), kind, "Unknown Edit op kind."),
    };

    /// <summary>The op kind of stored text.</summary>
    /// <param name="text">The text.</param>
    /// <returns>The kind.</returns>
    public static EditOpKind ParseKind(string text) => text switch
    {
        "place" => EditOpKind.Place,
        "remove" => EditOpKind.Remove,
        "modify" => EditOpKind.Modify,
        "terrain" => EditOpKind.Terrain,
        "kitPiece" => EditOpKind.KitPiece,
        _ => throw Diagnostics.ServerErrors.PersistenceLoadFailed("An Edit op", $"unknown kind \"{text}\""),
    };

    private static async Task<IReadOnlyList<EditOperation>> ReadOpsAsync(SqliteCommand command, CancellationToken cancellationToken)
    {
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        var ops = new List<EditOperation>();
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            var chunk = new ChunkKey(reader.GetInt32(0), reader.GetInt32(1));
            Vector3d? position = reader.IsDBNull(6) ? null : PersistedPosition.ToAbsolute(chunk, reader.GetDouble(6), reader.GetDouble(7), reader.GetDouble(8));
            QuaternionD? rotation = reader.IsDBNull(9) ? null : new QuaternionD(reader.GetDouble(9), reader.GetDouble(10), reader.GetDouble(11), reader.GetDouble(12));
            ops.Add(EditOpPayloads.FromStored(new EditOperation(
                chunk,
                (uint)reader.GetInt64(2),
                ParseKind(reader.GetString(3)),
                reader.GetString(4),
                reader.GetString(5),
                position,
                rotation,
                PersistenceBlobs.DecodeNamed((byte[])reader.GetValue(13)))));
        }

        return ops;
    }
}
