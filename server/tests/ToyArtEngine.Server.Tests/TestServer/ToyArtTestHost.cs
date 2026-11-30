using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Logging.Console;

namespace ToyArtEngine.Server.Tests.TestServer;

/// <summary>A signed-in test client: the client (which holds the refresh cookie), its access token and Account.</summary>
/// <param name="Client">The client the sign-in ran on; it keeps the <c>toyart_refresh</c> cookie.</param>
/// <param name="AccessToken">The access token of the answer.</param>
/// <param name="AccountId">The Account id.</param>
/// <param name="Account">The <c>account</c> object of the answer.</param>
public sealed record TestSession(HttpClient Client, string AccessToken, string AccountId, JsonElement Account);

/// <summary>
/// The DevHost in environment <c>Testing</c> over a fresh temp folder (database, data root, content
/// root), with a fixed signing key (M06 contract §16.1). Options are overridden through
/// <c>UseSetting</c>, never by editing appsettings.json. Clients talk to <c>https://localhost</c> and
/// keep cookies, so the <c>Secure</c> refresh cookie round-trips. PBKDF2 keeps 600,000 iterations,
/// so a test class shares one host (<c>IClassFixture&lt;ToyArtTestHost&gt;</c>).
/// </summary>
public class ToyArtTestHost : WebApplicationFactory<Program>
{
    /// <summary>Base64 of a fixed 32-byte test key (never used outside tests).</summary>
    public const string SigningKey = "VG95QXJ0RW5naW5lIHRlc3Qgc2lnbmluZyBrZXkgMzI=";

    /// <summary>The Project id of the test server.</summary>
    public const string ProjectId = "test";

    private readonly Dictionary<string, string?> _settings;
    private readonly string _environment;
    private bool _cleanedUp;

    /// <summary>A host with the default test settings in environment <c>Testing</c>.</summary>
    public ToyArtTestHost()
        : this(null)
    {
    }

    /// <summary>A host with extra configuration (keys like <c>ToyArt:Project:Storage</c>) and an environment; subclasses with a parameterless constructor pass them, so xUnit can share them as class fixtures.</summary>
    /// <param name="settings">Settings applied after the defaults (null values remove nothing; they set null).</param>
    /// <param name="environment">The host environment. Default <c>Testing</c>.</param>
    protected ToyArtTestHost(IReadOnlyDictionary<string, string?>? settings, string environment = "Testing")
    {
        TempRoot = Path.Combine(Path.GetTempPath(), "toyart-tests", Guid.NewGuid().ToString("N"));
        ContentRoot = Path.Combine(TempRoot, "content");
        Directory.CreateDirectory(ContentRoot);
        _environment = environment;
        _settings = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase)
        {
            ["ToyArt:Storage:DatabasePath"] = DatabasePath,
            ["ToyArt:Storage:DataRoot"] = DataRoot,
            ["ToyArt:Project:Id"] = ProjectId,
            ["ToyArt:Project:ContentRoot"] = ContentRoot,
            ["ToyArt:Auth:SigningKey"] = SigningKey,

            // Every TestServer request comes from one IP, and a test class shares one host: limits high
            // enough that no test meets them by accident. RateLimitTests sets its own low limits.
            ["ToyArt:RateLimits:PerIpPerMinute"] = "100000",
            ["ToyArt:RateLimits:AuthPerIpPerMinute"] = "100000",
            ["ToyArt:RateLimits:PerAccountPerMinute"] = "100000",
            ["ToyArt:RateLimits:UploadsPerAccountPerMinute"] = "100000",
        };
        foreach (var (key, value) in settings ?? new Dictionary<string, string?>())
        {
            _settings[key] = value;
        }

        ClientOptions.BaseAddress = new Uri("https://localhost");
        ClientOptions.HandleCookies = true;
    }

    /// <summary>The temp folder of this host; deleted on dispose.</summary>
    public string TempRoot { get; }

    /// <summary>The SQLite file.</summary>
    public string DatabasePath => Path.Combine(TempRoot, "toyart.db");

    /// <summary>The blob folder.</summary>
    public string DataRoot => Path.Combine(TempRoot, "data");

    /// <summary>The Project's content folder (files mode).</summary>
    public string ContentRoot { get; }

    /// <summary>A client whose requests carry <c>Authorization: Bearer <paramref name="accessToken"/></c>.</summary>
    /// <param name="accessToken">The access token.</param>
    /// <returns>A new client; the caller disposes it.</returns>
    public HttpClient AuthorizedClient(string accessToken)
    {
        var client = CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        return client;
    }

    /// <summary>Signs in as a new guest (<c>POST /api/auth/guest</c>).</summary>
    /// <param name="client">The client to use (keeps the cookie); default a new one.</param>
    /// <param name="displayName">Optional display name.</param>
    /// <param name="cancellationToken">Aborts the request.</param>
    /// <returns>The session.</returns>
    public Task<TestSession> GuestAsync(HttpClient? client = null, string? displayName = null, CancellationToken cancellationToken = default) =>
        SignInAsync(client, "/api/auth/guest", new Dictionary<string, string?> { ["displayName"] = displayName }, cancellationToken);

    /// <summary>Registers a new Account (<c>POST /api/auth/register</c>).</summary>
    /// <param name="username">The username.</param>
    /// <param name="password">The password.</param>
    /// <param name="displayName">Optional display name.</param>
    /// <param name="client">The client to use (keeps the cookie); default a new one.</param>
    /// <param name="cancellationToken">Aborts the request.</param>
    /// <returns>The session.</returns>
    public Task<TestSession> RegisterAsync(
        string username, string password, string? displayName = null, HttpClient? client = null, CancellationToken cancellationToken = default) =>
        SignInAsync(
            client,
            "/api/auth/register",
            new Dictionary<string, string?> { ["username"] = username, ["password"] = password, ["displayName"] = displayName },
            cancellationToken);

    /// <summary>Signs in with username and password (<c>POST /api/auth/login</c>).</summary>
    /// <param name="username">The username.</param>
    /// <param name="password">The password.</param>
    /// <param name="client">The client to use (keeps the cookie); default a new one.</param>
    /// <param name="cancellationToken">Aborts the request.</param>
    /// <returns>The session.</returns>
    public Task<TestSession> LoginAsync(string username, string password, HttpClient? client = null, CancellationToken cancellationToken = default) =>
        SignInAsync(
            client,
            "/api/auth/login",
            new Dictionary<string, string?> { ["username"] = username, ["password"] = password },
            cancellationToken);

    /// <inheritdoc/>
    public override async ValueTask DisposeAsync()
    {
        await base.DisposeAsync().ConfigureAwait(false);
        CleanUp();
        GC.SuppressFinalize(this);
    }

    /// <inheritdoc/>
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        ArgumentNullException.ThrowIfNull(builder);
        builder.UseEnvironment(_environment);
        foreach (var (key, value) in _settings)
        {
            builder.UseSetting(key, value);
        }

        // Keep test output readable: Testing writes JSON console logs (§6.3); only the console provider goes.
        builder.ConfigureTestServices(services =>
        {
            var console = services.Where(service => service.ImplementationType == typeof(ConsoleLoggerProvider)).ToList();
            console.ForEach(service => services.Remove(service));
        });
    }

    /// <inheritdoc/>
    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (disposing)
        {
            CleanUp();
        }
    }

    private async Task<TestSession> SignInAsync(
        HttpClient? client, string path, Dictionary<string, string?> body, CancellationToken cancellationToken)
    {
        client ??= CreateClient();
        using var response = await client.PostAsJsonAsync(new Uri(path, UriKind.Relative), body, cancellationToken).ConfigureAwait(false);
        var text = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException($"POST {path} answered {(int)response.StatusCode}: {text}");
        }

        using var json = JsonDocument.Parse(text);
        var account = json.RootElement.GetProperty("account").Clone();
        return new TestSession(
            client,
            json.RootElement.GetProperty("accessToken").GetString()!,
            account.GetProperty("id").GetString()!,
            account);
    }

    private void CleanUp()
    {
        if (_cleanedUp)
        {
            return;
        }

        _cleanedUp = true;
        SqliteConnection.ClearAllPools();
        try
        {
            Directory.Delete(TempRoot, recursive: true);
        }
        catch (IOException)
        {
            // A file still open elsewhere: leave it to the OS temp cleanup.
        }
        catch (UnauthorizedAccessException)
        {
            // Same.
        }
    }
}
