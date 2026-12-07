using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Hosting;

/// <summary>
/// Logs <c>LAN URL: http://192.168.1.20:5000</c> once per LAN address after start when a server
/// address binds all interfaces (M17 contract §6, DIST-13), so a host can type the URL on a phone or a
/// second PC. Off with <c>ToyArt:Hosting:LogLanUrls = false</c> and never in the <c>Testing</c> environment.
/// </summary>
internal sealed partial class LanUrlLogger : IHostedService
{
    private readonly IServer _server;
    private readonly IHostApplicationLifetime _lifetime;
    private readonly IHostEnvironment _environment;
    private readonly IOptions<ToyArtOptions> _options;
    private readonly Func<IReadOnlyList<InterfaceAddress>> _interfaces;
    private readonly ILogger _logger;
    private CancellationTokenRegistration _registration;

    /// <summary>Creates the logger.</summary>
    /// <param name="server">The server whose addresses are read.</param>
    /// <param name="lifetime">Signals <c>ApplicationStarted</c>.</param>
    /// <param name="environment">The host environment (nothing is logged in <c>Testing</c>).</param>
    /// <param name="options">The engine options (<c>Hosting:LogLanUrls</c>).</param>
    /// <param name="loggerFactory">Creates the <c>ToyArtEngine.Server</c> logger.</param>
    /// <param name="interfaces">The interface addresses; null = this machine's (tests pass a fake list).</param>
    public LanUrlLogger(
        IServer server,
        IHostApplicationLifetime lifetime,
        IHostEnvironment environment,
        IOptions<ToyArtOptions> options,
        ILoggerFactory loggerFactory,
        Func<IReadOnlyList<InterfaceAddress>>? interfaces = null)
    {
        ArgumentNullException.ThrowIfNull(loggerFactory);
        _server = server;
        _lifetime = lifetime;
        _environment = environment;
        _options = options;
        _interfaces = interfaces ?? LanUrls.FromThisMachine;
        _logger = loggerFactory.CreateLogger(ToyArtLogCategories.Server);
    }

    /// <inheritdoc/>
    public Task StartAsync(CancellationToken cancellationToken)
    {
        var enabled = (_options.Value.Hosting ?? new HostingOptions()).LogLanUrls;
        if (enabled && !_environment.IsEnvironment("Testing"))
        {
            _registration = _lifetime.ApplicationStarted.Register(LogUrls);
        }

        return Task.CompletedTask;
    }

    /// <inheritdoc/>
    public Task StopAsync(CancellationToken cancellationToken)
    {
        _registration.Dispose();
        return Task.CompletedTask;
    }

    /// <summary>Logs one line per LAN URL of the bound addresses; nothing when there is none.</summary>
    internal void LogUrls()
    {
        var addresses = _server.Features.Get<IServerAddressesFeature>()?.Addresses;
        if (addresses is null || addresses.Count == 0)
        {
            return;
        }

        foreach (var url in LanUrls.For(addresses, _interfaces()))
        {
            LogLanUrl(_logger, url);
        }
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "LAN URL: {Url}")]
    private static partial void LogLanUrl(ILogger logger, string url);
}
