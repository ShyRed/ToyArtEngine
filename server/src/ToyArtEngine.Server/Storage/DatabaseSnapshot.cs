using System.Globalization;
using Microsoft.Data.Sqlite;

namespace ToyArtEngine.Server.Storage;

/// <summary>
/// The online snapshot of a backup (M17 contract §10.2, ADR 0113): <c>VACUUM INTO</c> writes a
/// consistent, compacted copy of the database while other connections read and write.
/// </summary>
internal static class DatabaseSnapshot
{
    /// <summary>Writes a snapshot of <paramref name="database"/> to <paramref name="path"/>, which must not exist.</summary>
    /// <param name="database">The live database.</param>
    /// <param name="path">The new file.</param>
    /// <param name="cancellationToken">Aborts the snapshot.</param>
    /// <returns>The newest migration version applied to the snapshot.</returns>
    public static async Task<int> WriteAsync(SqliteDatabase database, string path, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(database);
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        int schemaVersion;
        await using (var version = connection.CreateCommand())
        {
            version.CommandText = "SELECT COALESCE(MAX(version), 0) FROM schema_migrations;";
            schemaVersion = Convert.ToInt32(await version.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false), CultureInfo.InvariantCulture);
        }

        await using var vacuum = connection.CreateCommand();
        vacuum.CommandText = "VACUUM INTO $path;";
        SqliteValues.Add(vacuum, "$path", path);
        await vacuum.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        return schemaVersion;
    }

    /// <summary>
    /// The distinct blob hashes the Asset records of a snapshot name: the blobs a backup of that
    /// snapshot must hold, whatever happened to the live blob folder since.
    /// </summary>
    /// <param name="path">A snapshot written by <see cref="WriteAsync"/>.</param>
    /// <param name="cancellationToken">Aborts the read.</param>
    /// <returns>The hashes, sorted ordinally.</returns>
    public static async Task<IReadOnlyList<string>> ReadAssetBlobsAsync(string path, CancellationToken cancellationToken)
    {
        // No pooling: the backup may delete or move the file right after this read.
        var connectionString = new SqliteConnectionStringBuilder { DataSource = path, Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString();
        await using var connection = new SqliteConnection(connectionString);
        await connection.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT DISTINCT sha256 FROM assets ORDER BY sha256;";
        var hashes = new List<string>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            hashes.Add(reader.GetString(0));
        }

        hashes.Sort(StringComparer.Ordinal);
        return hashes;
    }
}
