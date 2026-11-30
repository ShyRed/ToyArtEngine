using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Logging.Abstractions;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Tests.Storage;

/// <summary>A <see cref="SqliteDatabase"/> in a fresh temp folder, deleted on dispose.</summary>
internal sealed class TempDatabase : IDisposable
{
    public TempDatabase()
    {
        Folder = Path.Combine(Path.GetTempPath(), "toyart-tests", Guid.NewGuid().ToString("N"));
        Database = new SqliteDatabase(Path.Combine(Folder, "db", "toyart.db"), Path.Combine(Folder, "data"));
    }

    /// <summary>The temp folder.</summary>
    public string Folder { get; }

    /// <summary>The database (not created until a runner or <see cref="SqliteDatabase.EnsureCreated"/> runs).</summary>
    public SqliteDatabase Database { get; }

    /// <summary>A runner over the embedded migrations, or over <paramref name="migrations"/>.</summary>
    public MigrationRunner Runner(IReadOnlyList<Migration>? migrations = null) =>
        new(Database, null, NullLoggerFactory.Instance, migrations ?? MigrationRunner.LoadEmbedded());

    /// <summary>Runs a SQL script (test setup only).</summary>
    public void Execute(string sql)
    {
        Database.EnsureCreated();
        using var connection = Database.Open();
        using var command = connection.CreateCommand();
        command.CommandText = sql;
        command.ExecuteNonQuery();
    }

    /// <summary>The first column of every row of a query.</summary>
    public List<string> Column(string sql)
    {
        using var connection = Database.Open();
        using var command = connection.CreateCommand();
        command.CommandText = sql;
        using var reader = command.ExecuteReader();
        var values = new List<string>();
        while (reader.Read())
        {
            values.Add(reader.IsDBNull(0) ? "<null>" : Convert.ToString(reader.GetValue(0), System.Globalization.CultureInfo.InvariantCulture)!);
        }

        return values;
    }

    public void Dispose()
    {
        Database.Dispose();
        SqliteConnection.ClearAllPools();
        try
        {
            Directory.Delete(Folder, recursive: true);
        }
        catch (IOException)
        {
            // Left for the OS temp cleanup.
        }
    }
}
