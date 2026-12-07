using System.Security.Cryptography;
using Microsoft.AspNetCore.Builder;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server;
using ToyArtEngine.Server.Configuration;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Generation.Critical.Internal;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Testing;

/// <summary>
/// The engine composition a <see cref="RoomFixture"/> runs on: the same <c>AddToyArtEngine</c>
/// services a Game server registers (plus the Game's own registrations), built but never started as
/// a web host. Rooms come from a <see cref="RoomManager"/> without tick loops; only the persistence
/// writer and the critical generation workers run in the background. Storage lives in a fresh temp
/// folder that is deleted on dispose.
/// </summary>
internal sealed class FixtureHost : IAsyncDisposable
{
    private readonly WebApplication _app;
    private readonly string _tempRoot;
    private readonly IHostedService[] _started;

    private FixtureHost(WebApplication app, string tempRoot, IHostedService[] started)
    {
        _app = app;
        _tempRoot = tempRoot;
        _started = started;
    }

    /// <summary>The built services.</summary>
    public IServiceProvider Services => _app.Services;

    /// <summary>The Room manager (no tick loops: the fixture ticks its Rooms).</summary>
    public RoomManager Rooms => _app.Services.GetRequiredService<RoomManager>();

    /// <summary>The resolved engine options.</summary>
    public ToyArtOptions Options => _app.Services.GetRequiredService<IOptions<ToyArtOptions>>().Value;

    /// <summary>Builds the services, migrates the database, validates the Game and starts the background workers.</summary>
    /// <param name="options">The fixture options.</param>
    /// <param name="addGame">The Game's registrations (<c>AddGameProtocol</c>, Rule Handlers, Critical Generators, ...).</param>
    /// <returns>The started host.</returns>
    public static async Task<FixtureHost> StartAsync(RoomFixtureOptions options, Action<ToyArtEngineBuilder>? addGame)
    {
        ArgumentNullException.ThrowIfNull(options);
        var tempRoot = Path.Combine(Path.GetTempPath(), "toyart-room-fixture", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(tempRoot);
        var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions
        {
            EnvironmentName = "Testing",
            ContentRootPath = tempRoot,
            ApplicationName = "ToyArtEngine.Testing",
        });
        builder.Logging.ClearProviders();
        var engine = builder.AddToyArtEngine(toyArt =>
        {
            toyArt.Storage.DatabasePath = Path.Combine(tempRoot, "toyart.db");
            toyArt.Storage.DataRoot = Path.Combine(tempRoot, "data");
            toyArt.Project.Id = "fixture";
            toyArt.Project.ContentRoot = Path.GetFullPath(options.ContentRoot);
            toyArt.Project.Storage = ProjectStorageModes.Files;
            toyArt.Auth.SigningKey = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
            toyArt.TickRateHz = options.TickRateHz;
            toyArt.Persistence.Scope = options.Persistence ? PersistenceOptions.LevelScope : PersistenceOptions.NoScope;
            options.Configure?.Invoke(toyArt);
        });
        addGame?.Invoke(engine);
        builder.Logging.ClearProviders(); // The engine adds its console logger; a test run stays quiet.
        builder.Services.Replace(ServiceDescriptor.Singleton(provider => new RoomManager(
            RoomSettings.From(provider.GetRequiredService<IOptions<ToyArtOptions>>().Value),
            TimeProvider.System,
            provider.GetRequiredService<ILoggerFactory>(),
            provider.GetRequiredService<ToyArtMetrics>(),
            runTickLoops: false,
            RoomServices.From(provider))));

        var app = builder.Build();
        try
        {
            app.Services.GetRequiredService<MigrationRunner>().Run();
            GameplayServices.Validate(app.Services);
            IHostedService[] started =
            [
                app.Services.GetRequiredService<PersistenceWriter>(),
                app.Services.GetRequiredService<CriticalGenerationService>(),
            ];
            foreach (var service in started)
            {
                await service.StartAsync(CancellationToken.None).ConfigureAwait(false);
            }

            return new FixtureHost(app, tempRoot, started);
        }
        catch
        {
            await app.DisposeAsync().ConfigureAwait(false);
            DeleteTempRoot(tempRoot);
            throw;
        }
    }

    /// <inheritdoc/>
    public async ValueTask DisposeAsync()
    {
        await Rooms.DisposeAsync().ConfigureAwait(false);
        foreach (var service in _started.Reverse())
        {
            await service.StopAsync(CancellationToken.None).ConfigureAwait(false);
        }

        await _app.DisposeAsync().ConfigureAwait(false);
        DeleteTempRoot(_tempRoot);
    }

    private static void DeleteTempRoot(string tempRoot)
    {
        SqliteConnection.ClearAllPools(); // Pooled connections keep the file open on Windows.
        try
        {
            Directory.Delete(tempRoot, recursive: true);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            // A temp folder left behind is harmless; the next run uses a new one.
        }
    }
}
