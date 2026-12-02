using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.Realtime;

/// <summary>
/// Registers the realtime endpoint's services: Players, Rooms, the connection hub, the persistence
/// writer's hosted service and the graceful shutdown (with the host's shutdown timeout raised to
/// cover it). Called by AddToyArtEngine.
/// </summary>
internal static class RealtimeServices
{
    /// <summary>The longest wait for connections to close on host stop (best effort, §9.5).</summary>
    public static readonly TimeSpan ShutdownGrace = TimeSpan.FromSeconds(2);

    /// <summary>How much longer than <c>Persistence:ShutdownTimeout</c> the host waits for its services to stop (M10 §10.1).</summary>
    public static readonly TimeSpan HostShutdownMargin = TimeSpan.FromSeconds(5);

    /// <summary>Adds the services of this feature.</summary>
    /// <param name="engine">The engine builder.</param>
    public static void Add(ToyArtEngineBuilder engine)
    {
        ArgumentNullException.ThrowIfNull(engine);
        var services = engine.Services;
        services.AddSingleton<PlayerRegistry>();
        services.AddSingleton<RoomManager>();
        services.AddSingleton<CriticalPreviewPermission>();
        services.AddSingleton<RealtimeHub>();

        // Hosted services stop in reverse registration order: the writer is registered first so it
        // stops last, after the realtime shutdown queued every Room's final batch (M10 §10.7).
        services.AddHostedService(provider => provider.GetRequiredService<PersistenceWriter>());
        services.AddHostedService<RealtimeShutdown>();
        services.AddOptions<HostOptions>().Configure<IOptions<ToyArtOptions>>((host, toyArt) =>
        {
            var needed = toyArt.Value.Persistence.ShutdownTimeout + HostShutdownMargin;
            if (host.ShutdownTimeout < needed)
            {
                host.ShutdownTimeout = needed;
            }
        });
    }

    /// <summary>
    /// On host stop (M10 §10.7): refuse new Hellos, save and close every Room within
    /// <c>Persistence:ShutdownTimeout</c>, then <c>Disconnect{ serverShutdown }</c> to every connection
    /// (within 2 s), then the Room tick loops stop.
    /// </summary>
    private sealed class RealtimeShutdown(RealtimeHub hub, RoomManager rooms, IRoomShutdown roomShutdown) : IHostedService
    {
        public Task StartAsync(CancellationToken cancellationToken) => Task.CompletedTask;

        public async Task StopAsync(CancellationToken cancellationToken)
        {
            hub.BeginShutdown();
            await roomShutdown.ShutdownAsync(hub.Options.Persistence.ShutdownTimeout, cancellationToken).ConfigureAwait(false);
            await hub.ShutdownAsync(ShutdownGrace).ConfigureAwait(false);
            await rooms.DisposeAsync().ConfigureAwait(false);
        }
    }
}
