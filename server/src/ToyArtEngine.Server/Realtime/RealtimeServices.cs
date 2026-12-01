using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.Realtime;

/// <summary>Registers the realtime endpoint's services: Players, Rooms, the connection hub and the shutdown notice. Called by AddToyArtEngine.</summary>
internal static class RealtimeServices
{
    /// <summary>The longest wait for connections to close on host stop (best effort, §9.5).</summary>
    public static readonly TimeSpan ShutdownGrace = TimeSpan.FromSeconds(2);

    /// <summary>Adds the services of this feature.</summary>
    /// <param name="engine">The engine builder.</param>
    public static void Add(ToyArtEngineBuilder engine)
    {
        ArgumentNullException.ThrowIfNull(engine);
        var services = engine.Services;
        services.AddSingleton<PlayerRegistry>();
        services.AddSingleton<RoomManager>();
        services.AddSingleton<RealtimeHub>();
        services.AddHostedService<RealtimeShutdown>();
    }

    /// <summary>On host stop: <c>Disconnect{ serverShutdown }</c> to every connection (within 2 s), then the Room tick loops stop.</summary>
    private sealed class RealtimeShutdown(RealtimeHub hub, RoomManager rooms) : IHostedService
    {
        public Task StartAsync(CancellationToken cancellationToken) => Task.CompletedTask;

        public async Task StopAsync(CancellationToken cancellationToken)
        {
            await hub.ShutdownAsync(ShutdownGrace).ConfigureAwait(false);
            await rooms.DisposeAsync().ConfigureAwait(false);
        }
    }
}
