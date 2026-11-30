using System.Diagnostics;
using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Storage;

/// <summary>One plain-SQL migration: <c>Storage/Migrations/NNNN_&lt;slug&gt;.sql</c>.</summary>
/// <param name="Version">The four-digit number, e.g. 1.</param>
/// <param name="FileName">The file name, e.g. <c>0001_init.sql</c>.</param>
/// <param name="Sql">The script text with LF line endings.</param>
internal sealed record Migration(int Version, string FileName, string Sql);

/// <summary>
/// Applies the embedded migrations at startup (§8.2): each pending migration runs in its own
/// transaction together with its <c>schema_migrations</c> row. A failure rolls that migration back
/// and throws TAE8701; a database that names a version this server does not have throws TAE8702.
/// </summary>
internal sealed partial class MigrationRunner
{
    /// <summary>Logical-name prefix of the embedded migration scripts.</summary>
    public const string ResourcePrefix = "ToyArtEngine.Server.Storage.Migrations.";

    private readonly SqliteDatabase _database;
    private readonly ToyArtMetrics? _metrics;
    private readonly ILogger _logger;
    private readonly IReadOnlyList<Migration> _migrations;

    /// <summary>A runner over the migrations embedded in the server assembly.</summary>
    public MigrationRunner(SqliteDatabase database, ToyArtMetrics metrics, ILoggerFactory loggerFactory)
        : this(database, metrics, loggerFactory, LoadEmbedded())
    {
    }

    /// <summary>A runner over explicit migrations (tests).</summary>
    internal MigrationRunner(SqliteDatabase database, ToyArtMetrics? metrics, ILoggerFactory loggerFactory, IReadOnlyList<Migration> migrations)
    {
        ArgumentNullException.ThrowIfNull(loggerFactory);
        _database = database;
        _metrics = metrics;
        _logger = loggerFactory.CreateLogger(ToyArtLogCategories.ForCategory("storage"));
        _migrations = [.. migrations.OrderBy(migration => migration.Version)];
    }

    /// <summary>True once <see cref="Run"/> completed (the /readyz database check).</summary>
    public bool Completed { get; private set; }

    /// <summary>The migrations this runner knows, sorted by version.</summary>
    public IReadOnlyList<Migration> Migrations => _migrations;

    /// <summary>Creates the database when missing and applies every pending migration.</summary>
    /// <exception cref="ToyArtException">TAE8701 migration failed, TAE8702 database newer than server, TAE8703 storage unavailable.</exception>
    public void Run()
    {
        _database.EnsureCreated();
        using var connection = _database.Open();
        using (var create = connection.CreateCommand())
        {
            create.CommandText = "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);";
            create.ExecuteNonQuery();
        }

        var applied = ReadAppliedVersions(connection);
        var known = _migrations.Select(migration => migration.Version).ToHashSet();
        var unknown = applied.Where(version => !known.Contains(version)).Order().ToArray();
        if (unknown.Length > 0)
        {
            throw ServerErrors.DatabaseNewerThanServer(unknown, known.Count == 0 ? 0 : known.Max());
        }

        foreach (var migration in _migrations.Where(migration => !applied.Contains(migration.Version)))
        {
            Apply(connection, migration);
        }

        Completed = true;
    }

    /// <summary>The migrations embedded in the server assembly, sorted by version.</summary>
    /// <exception cref="InvalidOperationException">A resource name breaks the NNNN_slug.sql rule or two share a number.</exception>
    public static IReadOnlyList<Migration> LoadEmbedded()
    {
        var assembly = typeof(MigrationRunner).Assembly;
        var migrations = new List<Migration>();
        foreach (var resource in assembly.GetManifestResourceNames())
        {
            if (!resource.StartsWith(ResourcePrefix, StringComparison.Ordinal))
            {
                continue;
            }

            var fileName = resource[ResourcePrefix.Length..];
            using var stream = assembly.GetManifestResourceStream(resource)!;
            using var reader = new StreamReader(stream);
            migrations.Add(Parse(fileName, reader.ReadToEnd()));
        }

        var duplicate = migrations.GroupBy(migration => migration.Version).FirstOrDefault(group => group.Count() > 1);
        if (duplicate is not null)
        {
            throw new InvalidOperationException($"Two migrations share the number {duplicate.Key}: {string.Join(", ", duplicate.Select(m => m.FileName))}.");
        }

        return [.. migrations.OrderBy(migration => migration.Version)];
    }

    /// <summary>A migration from its file name and text (line endings normalized to LF).</summary>
    /// <exception cref="InvalidOperationException">The name breaks the NNNN_slug.sql rule.</exception>
    public static Migration Parse(string fileName, string text)
    {
        var match = FileNamePattern().Match(fileName);
        if (!match.Success)
        {
            throw new InvalidOperationException($"Migration file \"{fileName}\" must be named NNNN_<slug>.sql (four digits, kebab or snake slug).");
        }

        var version = int.Parse(match.Groups[1].Value, CultureInfo.InvariantCulture);
        return new Migration(version, fileName, text.ReplaceLineEndings("\n"));
    }

    private void Apply(SqliteConnection connection, Migration migration)
    {
        var stopwatch = Stopwatch.StartNew();
        using var transaction = connection.BeginTransaction();
        try
        {
            using (var script = connection.CreateCommand())
            {
                script.Transaction = transaction;
                // S1 exception: the text is an embedded migration file, never request data.
                script.CommandText = migration.Sql;
                script.ExecuteNonQuery();
            }

            using (var record = connection.CreateCommand())
            {
                record.Transaction = transaction;
                record.CommandText = "INSERT INTO schema_migrations (version, name, applied_at) VALUES ($version, $name, $appliedAt);";
                SqliteValues.Add(record, "$version", migration.Version);
                SqliteValues.Add(record, "$name", migration.FileName);
                SqliteValues.Add(record, "$appliedAt", SqliteValues.FormatTime(DateTimeOffset.UtcNow));
                record.ExecuteNonQuery();
            }

            transaction.Commit();
        }
        catch (SqliteException exception)
        {
            transaction.Rollback();
            throw ServerErrors.MigrationFailed(migration.FileName, exception.Message);
        }

        _metrics?.RecordMigrationDuration(stopwatch.Elapsed.TotalMilliseconds);
        LogApplied(_logger, migration.FileName, stopwatch.ElapsedMilliseconds);
    }

    private static HashSet<int> ReadAppliedVersions(SqliteConnection connection)
    {
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT version FROM schema_migrations;";
        using var reader = command.ExecuteReader();
        var versions = new HashSet<int>();
        while (reader.Read())
        {
            versions.Add(reader.GetInt32(0));
        }

        return versions;
    }

    [GeneratedRegex(@"^(\d{4})_([a-z0-9]+(?:[-_][a-z0-9]+)*)\.sql$")]
    private static partial Regex FileNamePattern();

    [LoggerMessage(Level = LogLevel.Information, Message = "Applied migration {Migration} in {ElapsedMs} ms")]
    private static partial void LogApplied(ILogger logger, string migration, long elapsedMs);
}
