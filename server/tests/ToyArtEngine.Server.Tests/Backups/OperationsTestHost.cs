using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Tests.Projects;
using ToyArtEngine.Server.Tests.Realtime;

namespace ToyArtEngine.Server.Tests.Backups;

/// <summary>
/// A <see cref="ContentTestHost"/> whose admin routes accept any signed-in test Account (the admin
/// policy's own rules are tested with the admin stream's tests), with its backup folder in the host's
/// temp folder and, optionally, a <see cref="ManualTimeProvider"/> as the server's clock. Scheduled
/// backups are off unless the settings turn them on.
/// </summary>
public class OperationsTestHost : ContentTestHost
{
    /// <summary>The authentication scheme <see cref="ContentTestHost"/> registers for <c>X-Test-Account</c>.</summary>
    private const string ContentTestScheme = "ContentTest";

    private readonly ManualTimeProvider? _clock;

    /// <summary>A host in database mode with default settings.</summary>
    public OperationsTestHost()
        : this(null)
    {
    }

    /// <summary>A host with extra settings and an optional manual clock.</summary>
    /// <param name="settings">Settings applied after the defaults.</param>
    /// <param name="clock">The server's clock, or null for the system clock.</param>
    internal OperationsTestHost(IReadOnlyDictionary<string, string?>? settings, ManualTimeProvider? clock = null)
        : base(WithDefaults(settings))
    {
        _clock = clock;
    }

    /// <summary>The backup folder (<c>ToyArt:Backups:Directory</c>).</summary>
    public string BackupDirectory => Path.Combine(TempRoot, "backups");

    /// <summary>A client acting as an existing Account (no new row is written).</summary>
    /// <param name="accountId">The Account id.</param>
    /// <returns>A new client; the caller disposes it.</returns>
    public HttpClient ClientFor(string accountId)
    {
        var client = CreateClient();
        client.DefaultRequestHeaders.Add(AccountHeader, accountId);
        return client;
    }

    /// <summary>Every row of every table, ordered by all columns, as text (blobs in hex).</summary>
    /// <returns>Table name → rows.</returns>
    public SortedDictionary<string, List<string>> DumpTables()
    {
        var dump = new SortedDictionary<string, List<string>>(StringComparer.Ordinal);
        using var connection = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = DatabasePath, Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString());
        connection.Open();
        var tables = new List<string>();
        using (var list = connection.CreateCommand())
        {
            list.CommandText = "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name;";
            using var reader = list.ExecuteReader();
            while (reader.Read())
            {
                tables.Add(reader.GetString(0));
            }
        }

        foreach (var table in tables)
        {
            using var select = connection.CreateCommand();
            select.CommandText = $"SELECT * FROM \"{table}\";";
            using var reader = select.ExecuteReader();
            var rows = new List<string>();
            while (reader.Read())
            {
                var values = Enumerable.Range(0, reader.FieldCount).Select(index => reader.IsDBNull(index)
                    ? "<null>"
                    : reader.GetValue(index) is byte[] bytes ? Convert.ToHexString(bytes) : Convert.ToString(reader.GetValue(index), System.Globalization.CultureInfo.InvariantCulture));
                rows.Add(string.Join(" | ", values));
            }

            rows.Sort(StringComparer.Ordinal);
            dump[table] = rows;
        }

        return dump;
    }

    /// <summary>Every blob file under the data root: relative path → bytes in hex.</summary>
    /// <returns>The blobs.</returns>
    public SortedDictionary<string, string> DumpBlobs()
    {
        var folder = Path.Combine(DataRoot, "blobs");
        var blobs = new SortedDictionary<string, string>(StringComparer.Ordinal);
        if (Directory.Exists(folder))
        {
            foreach (var file in Directory.EnumerateFiles(folder, "*", SearchOption.AllDirectories))
            {
                blobs[Path.GetRelativePath(folder, file).Replace('\\', '/')] = Convert.ToHexString(File.ReadAllBytes(file));
            }
        }

        return blobs;
    }

    /// <inheritdoc/>
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.UseSetting("ToyArt:Backups:Directory", BackupDirectory);
        builder.ConfigureTestServices(services =>
        {
            services.AddAuthorization(options =>
                options.AddPolicy(ToyArtPolicies.Admin, rule => rule.AddAuthenticationSchemes(ContentTestScheme).RequireAuthenticatedUser()));
            if (_clock is not null)
            {
                services.AddSingleton<TimeProvider>(_clock);
            }
        });
    }

    private static Dictionary<string, string?> WithDefaults(IReadOnlyDictionary<string, string?>? settings)
    {
        var all = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase) { ["ToyArt:Backups:Enabled"] = "false" };
        foreach (var (key, value) in settings ?? new Dictionary<string, string?>())
        {
            all[key] = value;
        }

        return all;
    }
}
