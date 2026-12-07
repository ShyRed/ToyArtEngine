using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Realtime;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.Admin;

/// <summary>
/// Starts the admin API's background parts with the host (M17 contract §7.1, §8): the start time, the
/// metrics listener and the Room, Player and connection gauges; after <c>ApplicationStarted</c> it
/// logs TAE8510 when <c>Admin:Port</c> is the port of no bound address.
/// </summary>
internal sealed partial class AdminStartup(
    ServerUptime uptime,
    MetricsText metricsText,
    ToyArtMetrics metrics,
    RoomManager rooms,
    RealtimeHub hub,
    IServer server,
    IHostApplicationLifetime lifetime,
    IOptions<ToyArtOptions> options,
    ILoggerFactory loggers) : IHostedService
{
    private readonly ILogger _logger = loggers.CreateLogger(ToyArtLogCategories.Server);

    /// <inheritdoc/>
    public Task StartAsync(CancellationToken cancellationToken)
    {
        _ = uptime.StartedAt;
        _ = metricsText; // Constructed: the listener runs from now on.
        metrics.ObserveOperations(rooms.CountByKind, hub.CountPlayersOnline, () => hub.Count);
        if (options.Value.Admin is { Enabled: true, Port: { } port })
        {
            lifetime.ApplicationStarted.Register(() => CheckAdminPort(port));
        }

        return Task.CompletedTask;
    }

    /// <inheritdoc/>
    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    /// <summary>True when one of <paramref name="addresses"/> listens on <paramref name="port"/>.</summary>
    /// <param name="addresses">The server's bound addresses (<c>http://127.0.0.1:5081</c>, <c>http://+:80</c>, …).</param>
    /// <param name="port">The admin port.</param>
    /// <returns>True when some address has that port.</returns>
    internal static bool IsBound(IEnumerable<string> addresses, int port) =>
        addresses.Any(address =>
        {
            try
            {
                return BindingAddress.Parse(address).Port == port;
            }
            catch (FormatException)
            {
                return false;
            }
        });

    private void CheckAdminPort(int port)
    {
        var addresses = server.Features.Get<IServerAddressesFeature>()?.Addresses ?? [];
        if (!IsBound(addresses, port))
        {
            var error = ServerErrors.AdminPortNotBound(port);
            LogAdminPortNotBound(_logger, error.Code, error.What, error.Fix);
        }
    }

    [LoggerMessage(Level = LogLevel.Error, Message = "{Code} {What} {Fix}")]
    private static partial void LogAdminPortNotBound(ILogger logger, string code, string what, string fix);
}
