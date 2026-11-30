using System.Collections.Concurrent;
using System.Net;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Tests.TestServer;
using Xunit;

namespace ToyArtEngine.Server.Tests.Auth;

/// <summary>The test host with every log message (all levels, all categories) captured as text.</summary>
public sealed class LogCapturingHost : ToyArtTestHost
{
    /// <summary>Every formatted log message and exception text.</summary>
    public ConcurrentQueue<string> Logs { get; } = new();

    /// <inheritdoc/>
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.ConfigureLogging(logging => logging
            .AddProvider(new CapturingProvider(Logs))
            .AddFilter<CapturingProvider>(null, LogLevel.Trace));
    }

    private sealed class CapturingProvider(ConcurrentQueue<string> logs) : ILoggerProvider
    {
        public ILogger CreateLogger(string categoryName) => new CapturingLogger(categoryName, logs);

        public void Dispose()
        {
        }
    }

    private sealed class CapturingLogger(string category, ConcurrentQueue<string> logs) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state)
            where TState : notnull =>
            null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) =>
            logs.Enqueue($"{category} {logLevel}: {formatter(state, exception)} {exception}");
    }
}

/// <summary>
/// Invariant S2: passwords, password hashes, refresh tokens and the signing key never appear in a
/// response body or a log message; access tokens never reach the logs. Runs a full auth round trip
/// and searches everything it produced.
/// </summary>
public sealed class SecretLeakTests(LogCapturingHost host) : IClassFixture<LogCapturingHost>
{
    private const string GuestPassword = "guest secret passphrase";
    private const string Password = "registered secret passphrase";
    private const string WrongPassword = "wrong secret passphrase";

    private readonly List<string> _bodies = [];
    private readonly List<string> _refreshTokens = [];
    private readonly List<string> _accessTokens = [];

    [Fact]
    public async Task NoSecretReachesABodyOrALog()
    {
        var username = AuthApi.NewUsername();
        using var client = AuthApi.RawClient(host);

        // Guest, settings, upgrade.
        var guest = await RecordAsync(AuthApi.PostAsync(client, "/api/auth/guest"));
        using (var guestClient = AuthApi.RawClient(host, _accessTokens[^1]))
        {
            await RecordAsync(guestClient.PutAsync(
                new Uri("/api/account/settings", UriKind.Relative),
                new StringContent("""{"type":"settings","formatVersion":1}""", System.Text.Encoding.UTF8, "application/json"),
                TestContext.Current.CancellationToken));
            await RecordAsync(AuthApi.PostAsync(guestClient, "/api/auth/upgrade", new { username = AuthApi.NewUsername(), password = GuestPassword }));
        }

        // Register, failed and successful login, rotation, reuse, logout.
        await RecordAsync(AuthApi.PostAsync(client, "/api/auth/register", new { username, password = Password }));
        await RecordAsync(AuthApi.PostAsync(client, "/api/auth/register", new { username, password = "short" }));
        await RecordAsync(AuthApi.PostAsync(client, "/api/auth/login", new { username, password = WrongPassword }));
        await RecordAsync(AuthApi.PostAsync(client, "/api/auth/login", new { username, password = Password }));
        var first = _refreshTokens[^1];
        await RecordAsync(AuthApi.CookieCallAsync(client, "/api/auth/refresh", first));
        var second = _refreshTokens[^1];
        await RecordAsync(AuthApi.CookieCallAsync(client, "/api/auth/refresh", first));
        await RecordAsync(AuthApi.CookieCallAsync(client, "/api/auth/logout", second));
        using (var authorized = AuthApi.RawClient(host, _accessTokens[^1]))
        {
            await RecordAsync(AuthApi.GetAsync(authorized, "/api/account"));
        }

        var secrets = new List<string>(_refreshTokens) { GuestPassword, Password, WrongPassword, ToyArtTestHost.SigningKey };
        secrets.Add(Convert.ToHexString(Convert.FromBase64String(ToyArtTestHost.SigningKey)));
        secrets.AddRange(StoredPasswordHashes());
        var logs = host.Logs.ToArray();

        Assert.Equal(HttpStatusCode.Created, guest);
        Assert.True(_refreshTokens.Count >= 4);
        Assert.NotEmpty(logs);
        foreach (var secret in secrets.Where(secret => secret.Length > 0))
        {
            Assert.DoesNotContain(_bodies, body => body.Contains(secret, StringComparison.Ordinal));
            Assert.DoesNotContain(logs, log => log.Contains(secret, StringComparison.Ordinal));
        }

        foreach (var accessToken in _accessTokens)
        {
            Assert.DoesNotContain(logs, log => log.Contains(accessToken, StringComparison.Ordinal));
        }

        // A password hash also never leaves the server in its parts (salt or key).
        foreach (var part in StoredPasswordHashes().SelectMany(hash => hash.Split('$').Skip(2)))
        {
            Assert.DoesNotContain(_bodies, body => body.Contains(part, StringComparison.Ordinal));
        }
    }

    private async Task<HttpStatusCode> RecordAsync(Task<HttpResponseMessage> call)
    {
        using var response = await call;
        var body = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        _bodies.Add(body);
        if (AuthApi.RefreshCookie(response) is { Length: > 0 } refresh)
        {
            _refreshTokens.Add(refresh);
        }

        if (body.Contains("\"accessToken\"", StringComparison.Ordinal))
        {
            using var json = System.Text.Json.JsonDocument.Parse(body);
            _accessTokens.Add(json.RootElement.GetProperty("accessToken").GetString()!);
        }

        return response.StatusCode;
    }

    private List<string> StoredPasswordHashes()
    {
        using var connection = new SqliteConnection($"Data Source={host.DatabasePath};Pooling=False");
        connection.Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT password_hash FROM accounts WHERE password_hash IS NOT NULL;";
        using var reader = command.ExecuteReader();
        var hashes = new List<string>();
        while (reader.Read())
        {
            hashes.Add(reader.GetString(0));
        }

        return hashes;
    }
}
