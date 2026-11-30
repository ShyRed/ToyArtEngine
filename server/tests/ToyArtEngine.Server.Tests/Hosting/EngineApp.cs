using System.Collections.Concurrent;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Console;
using ToyArtEngine.Server.Tests.TestServer;

namespace ToyArtEngine.Server.Tests.Hosting;

/// <summary>
/// A Game server built the way a Game Developer builds one (<c>WebApplication.CreateSlimBuilder</c>,
/// <c>AddToyArtEngine</c>, <c>MapToyArtEngine</c>) on an in-memory test server, over a fresh temp
/// folder. Unlike <see cref="ToyArtTestHost"/> it takes any environment, settings, extra services and
/// Game endpoints, and it captures every log line.
/// </summary>
internal sealed class EngineApp : IAsyncDisposable
{
    private EngineApp(WebApplication app, string tempRoot, CapturingLoggerProvider logs)
    {
        App = app;
        TempRoot = tempRoot;
        Logs = logs;
    }

    /// <summary>The running application.</summary>
    public WebApplication App { get; }

    /// <summary>The in-memory server.</summary>
    public Microsoft.AspNetCore.TestHost.TestServer Server => App.GetTestServer();

    /// <summary>The temp folder (content root, database, data root, content folder).</summary>
    public string TempRoot { get; }

    /// <summary>Every log line written so far.</summary>
    public CapturingLoggerProvider Logs { get; }

    /// <summary>The default settings: temp storage, the test signing key and a content folder.</summary>
    /// <param name="tempRoot">The temp folder.</param>
    /// <returns>The settings.</returns>
    public static Dictionary<string, string?> DefaultSettings(string tempRoot) => new(StringComparer.OrdinalIgnoreCase)
    {
        ["ToyArt:Storage:DatabasePath"] = Path.Combine(tempRoot, "toyart.db"),
        ["ToyArt:Storage:DataRoot"] = Path.Combine(tempRoot, "data"),
        ["ToyArt:Project:Id"] = ToyArtTestHost.ProjectId,
        ["ToyArt:Project:ContentRoot"] = Path.Combine(tempRoot, "content"),
        ["ToyArt:Auth:SigningKey"] = ToyArtTestHost.SigningKey,
    };

    /// <summary>Builds the app; throws whatever AddToyArtEngine, Build or MapToyArtEngine throws.</summary>
    /// <param name="environment">The host environment.</param>
    /// <param name="settings">Settings applied over <see cref="DefaultSettings"/> (a null value removes the key).</param>
    /// <param name="configureBuilder">Extra registrations after AddToyArtEngine (receives the engine builder).</param>
    /// <param name="configureApp">Game endpoints after MapToyArtEngine.</param>
    /// <param name="configure">The AddToyArtEngine callback.</param>
    /// <param name="prepare">Writes files into the temp folder before the app is built.</param>
    /// <returns>The started app.</returns>
    public static async Task<EngineApp> StartAsync(
        string environment = "Testing",
        IReadOnlyDictionary<string, string?>? settings = null,
        Action<ToyArtEngineBuilder>? configureBuilder = null,
        Action<WebApplication>? configureApp = null,
        Action<ToyArtOptions>? configure = null,
        Action<string>? prepare = null)
    {
        var tempRoot = Path.Combine(Path.GetTempPath(), "toyart-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(tempRoot, "content"));
        prepare?.Invoke(tempRoot);
        var values = DefaultSettings(tempRoot);
        foreach (var (key, value) in settings ?? new Dictionary<string, string?>())
        {
            if (value is null)
            {
                values.Remove(key);
            }
            else
            {
                values[key] = value;
            }
        }

        var logs = new CapturingLoggerProvider();
        WebApplication? app = null;
        try
        {
            var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions
            {
                EnvironmentName = environment,
                ContentRootPath = tempRoot,
            });
            builder.WebHost.UseTestServer();
            builder.Configuration.AddInMemoryCollection(values);
            builder.Logging.AddProvider(logs);
            var engine = builder.AddToyArtEngine(configure);
            configureBuilder?.Invoke(engine);

            // Keep test output readable: the console formatter stays configured (LoggingTests reads it), only its provider goes.
            var console = builder.Services.Where(service => service.ImplementationType == typeof(ConsoleLoggerProvider)).ToList();
            console.ForEach(service => builder.Services.Remove(service));
            app = builder.Build();
            app.MapToyArtEngine();
            configureApp?.Invoke(app);
            await app.StartAsync().ConfigureAwait(false);
            return new EngineApp(app, tempRoot, logs);
        }
        catch
        {
            if (app is not null)
            {
                await app.DisposeAsync().ConfigureAwait(false);
            }

            DeleteTempRoot(tempRoot);
            throw;
        }
    }

    /// <summary>A client for <c>https://localhost/</c> (or another base address).</summary>
    /// <param name="baseAddress">The base address; default <c>https://localhost/</c>.</param>
    /// <returns>A new client; the caller disposes it.</returns>
    public HttpClient CreateClient(string baseAddress = "https://localhost/")
    {
        var client = Server.CreateClient();
        client.BaseAddress = new Uri(baseAddress);
        return client;
    }

    /// <summary>A required service of the app.</summary>
    /// <typeparam name="T">The service type.</typeparam>
    /// <returns>The service.</returns>
    public T Service<T>()
        where T : notnull => App.Services.GetRequiredService<T>();

    /// <inheritdoc/>
    public async ValueTask DisposeAsync()
    {
        await App.StopAsync().ConfigureAwait(false);
        await App.DisposeAsync().ConfigureAwait(false);
        DeleteTempRoot(TempRoot);
    }

    private static void DeleteTempRoot(string tempRoot)
    {
        SqliteConnection.ClearAllPools();
        try
        {
            Directory.Delete(tempRoot, recursive: true);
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

/// <summary>Collects every log line of an app, for assertions.</summary>
internal sealed class CapturingLoggerProvider : ILoggerProvider
{
    private readonly ConcurrentQueue<LogLine> _lines = new();

    /// <summary>Every line so far.</summary>
    public IReadOnlyList<LogLine> Lines => [.. _lines];

    /// <inheritdoc/>
    public ILogger CreateLogger(string categoryName) => new CapturingLogger(categoryName, _lines);

    /// <inheritdoc/>
    public void Dispose()
    {
    }

    private sealed class CapturingLogger(string category, ConcurrentQueue<LogLine> lines) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state)
            where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) =>
            lines.Enqueue(new LogLine(category, logLevel, formatter(state, exception), exception));
    }
}

/// <summary>One captured log line.</summary>
/// <param name="Category">The logger category.</param>
/// <param name="Level">The level.</param>
/// <param name="Message">The formatted message.</param>
/// <param name="Exception">The logged exception, or null.</param>
internal sealed record LogLine(string Category, LogLevel Level, string Message, Exception? Exception);
