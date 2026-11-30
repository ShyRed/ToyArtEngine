using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Storage;

/// <summary>
/// The Game's SQLite database (§8.1): owns the connection string and opens one pooled connection
/// per operation. Every connection waits up to 5 s for locks (<c>busy_timeout</c>) and uses
/// <c>synchronous=NORMAL</c>; the file is switched to WAL once at startup (<see cref="EnsureCreated"/>).
/// </summary>
internal sealed class SqliteDatabase : IDisposable
{
    /// <summary>How long a connection waits for a lock before failing, in milliseconds.</summary>
    public const int BusyTimeoutMilliseconds = 5000;

    /// <summary>Resolves the paths of <see cref="StorageOptions"/> against the host's content root.</summary>
    /// <param name="options">The engine options.</param>
    /// <param name="environment">The host environment (content root).</param>
    public SqliteDatabase(IOptions<ToyArtOptions> options, IHostEnvironment environment)
        : this(
            Resolve(environment, options.Value.Storage.DatabasePath),
            Resolve(environment, options.Value.Storage.DataRoot))
    {
    }

    /// <summary>A database at explicit absolute paths (tests and tools).</summary>
    /// <param name="databasePath">The SQLite file.</param>
    /// <param name="dataRoot">The blob folder.</param>
    public SqliteDatabase(string databasePath, string dataRoot)
    {
        DatabasePath = Path.GetFullPath(databasePath);
        DataRoot = Path.GetFullPath(dataRoot);
        ConnectionString = new SqliteConnectionStringBuilder
        {
            DataSource = DatabasePath,
            Cache = SqliteCacheMode.Private,
            Pooling = true,
            ForeignKeys = true,
        }.ToString();
    }

    /// <summary>Absolute path of the SQLite file.</summary>
    public string DatabasePath { get; }

    /// <summary>Absolute path of the blob folder (uploads, temp files).</summary>
    public string DataRoot { get; }

    /// <summary><c>Data Source=…;Cache=Private;Pooling=True;Foreign Keys=True</c>.</summary>
    public string ConnectionString { get; }

    /// <summary>
    /// Creates the folders of <see cref="DatabasePath"/> and <see cref="DataRoot"/>, opens the
    /// database and switches it to WAL. A path that cannot be created or opened is TAE8703.
    /// </summary>
    /// <exception cref="ToyArtException">TAE8703 storage unavailable.</exception>
    public void EnsureCreated()
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(DatabasePath)!);
            Directory.CreateDirectory(DataRoot);
            using var connection = Open();
            using var command = connection.CreateCommand();
            command.CommandText = "PRAGMA journal_mode=WAL;";
            command.ExecuteNonQuery();
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or SqliteException)
        {
            throw ServerErrors.StorageUnavailable(DatabasePath, DataRoot, exception.Message);
        }
    }

    /// <summary>Opens a new connection with the per-connection pragmas applied.</summary>
    /// <returns>The open connection; the caller disposes it.</returns>
    public SqliteConnection Open()
    {
        var connection = new SqliteConnection(ConnectionString);
        try
        {
            connection.Open();
            ApplyConnectionPragmas(connection);
            return connection;
        }
        catch
        {
            connection.Dispose();
            throw;
        }
    }

    /// <summary>Opens a new connection with the per-connection pragmas applied.</summary>
    /// <param name="cancellationToken">Aborts the open.</param>
    /// <returns>The open connection; the caller disposes it.</returns>
    public async Task<SqliteConnection> OpenAsync(CancellationToken cancellationToken)
    {
        var connection = new SqliteConnection(ConnectionString);
        try
        {
            await connection.OpenAsync(cancellationToken).ConfigureAwait(false);
            ApplyConnectionPragmas(connection);
            return connection;
        }
        catch
        {
            await connection.DisposeAsync().ConfigureAwait(false);
            throw;
        }
    }

    /// <summary>True when <c>SELECT 1</c> succeeds (the /readyz database check).</summary>
    /// <param name="cancellationToken">Aborts the query.</param>
    /// <returns>Whether the database answers.</returns>
    public async Task<bool> PingAsync(CancellationToken cancellationToken)
    {
        try
        {
            var connection = await OpenAsync(cancellationToken).ConfigureAwait(false);
            await using (connection.ConfigureAwait(false))
            {
                using var command = connection.CreateCommand();
                command.CommandText = "SELECT 1;";
                return Convert.ToInt64(await command.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false), System.Globalization.CultureInfo.InvariantCulture) == 1;
            }
        }
        catch (SqliteException)
        {
            return false;
        }
    }

    /// <summary>Closes the pooled connections, so the file can be moved or deleted.</summary>
    public void Dispose()
    {
        using var connection = new SqliteConnection(ConnectionString);
        SqliteConnection.ClearPool(connection);
    }

    private static void ApplyConnectionPragmas(SqliteConnection connection)
    {
        using var command = connection.CreateCommand();
        command.CommandText = "PRAGMA busy_timeout=5000; PRAGMA synchronous=NORMAL;";
        command.ExecuteNonQuery();
    }

    private static string Resolve(IHostEnvironment environment, string path) =>
        Path.GetFullPath(Path.Combine(environment.ContentRootPath, path));
}
