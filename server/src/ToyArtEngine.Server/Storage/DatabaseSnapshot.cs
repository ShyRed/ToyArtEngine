using System.Globalization;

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
}
