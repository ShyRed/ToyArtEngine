using System.Net;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace ToyArtEngine.Server.Hosting;

/// <summary>
/// Forwarded headers behind a reverse proxy (M17 contract §6): <c>X-Forwarded-For</c> and
/// <c>X-Forwarded-Proto</c> from one hop, trusted from loopback plus <c>ToyArt:Hosting:KnownProxies</c>
/// and <c>KnownNetworks</c>. <c>X-Forwarded-Host</c> is never applied.
/// </summary>
internal static partial class ForwardedHeaderSetup
{
    /// <summary>The warning logged at start when only loopback proxies are trusted.</summary>
    public const string LoopbackOnlyWarning =
        "forwarded headers are trusted only from loopback; set ToyArt:Hosting:KnownProxies or KnownNetworks";

    /// <summary>The loopback network trusted by default (ASP.NET's own default).</summary>
    private static readonly System.Net.IPNetwork LoopbackNetwork = new(IPAddress.Loopback, 8);

    /// <summary>Configures <see cref="ForwardedHeadersOptions"/> from the bound Hosting options.</summary>
    /// <param name="services">The service collection of the Game server.</param>
    public static void Add(IServiceCollection services) =>
        services.AddOptions<ForwardedHeadersOptions>()
            .Configure<IOptions<ToyArtOptions>>((forwarded, toyArt) => Apply(forwarded, toyArt.Value.Hosting ?? new HostingOptions()));

    /// <summary>
    /// True when forwarded headers apply: <c>Hosting:ForwardedHeaders</c> is true, or it is null and
    /// the M06 rule holds (<c>ASPNETCORE_FORWARDEDHEADERS_ENABLED=true</c>).
    /// </summary>
    /// <param name="hosting">The Hosting options.</param>
    /// <param name="configuration">The app configuration (the environment variable without its prefix, or with it).</param>
    /// <returns>Whether <c>UseForwardedHeaders</c> runs.</returns>
    public static bool IsEnabled(HostingOptions hosting, IConfiguration configuration)
    {
        ArgumentNullException.ThrowIfNull(hosting);
        ArgumentNullException.ThrowIfNull(configuration);
        return hosting.ForwardedHeaders ?? IsEnabledByEnvironment(configuration);
    }

    /// <summary>
    /// Sets the headers, the hop limit and the trusted proxies. The trust lists are rebuilt from
    /// scratch (loopback plus the configured entries), so the result does not depend on what the host
    /// defaults configured before.
    /// </summary>
    /// <param name="forwarded">The options to fill.</param>
    /// <param name="hosting">The Hosting options (already validated: every entry parses).</param>
    public static void Apply(ForwardedHeadersOptions forwarded, HostingOptions hosting)
    {
        ArgumentNullException.ThrowIfNull(forwarded);
        ArgumentNullException.ThrowIfNull(hosting);
        forwarded.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
        forwarded.ForwardLimit = 1;
        forwarded.KnownProxies.Clear();
        forwarded.KnownIPNetworks.Clear();
        forwarded.KnownProxies.Add(IPAddress.IPv6Loopback);
        forwarded.KnownIPNetworks.Add(LoopbackNetwork);
        foreach (var proxy in hosting.KnownProxies ?? [])
        {
            if (IPAddress.TryParse(proxy, out var address))
            {
                forwarded.KnownProxies.Add(address);
            }
        }

        foreach (var network in hosting.KnownNetworks ?? [])
        {
            if (System.Net.IPNetwork.TryParse(network, out var parsed))
            {
                forwarded.KnownIPNetworks.Add(parsed);
            }
        }
    }

    /// <summary>Adds the middleware when enabled, and warns once when only loopback is trusted.</summary>
    /// <param name="app">The Game server.</param>
    /// <param name="hosting">The Hosting options.</param>
    /// <param name="logger">The server logger.</param>
    public static void Use(WebApplication app, HostingOptions hosting, ILogger logger)
    {
        if (!IsEnabled(hosting, app.Configuration))
        {
            return;
        }

        if ((hosting.KnownProxies ?? []).Count == 0 && (hosting.KnownNetworks ?? []).Count == 0)
        {
            LogLoopbackOnly(logger, LoopbackOnlyWarning);
        }

        app.UseForwardedHeaders();
    }

    /// <summary>ASP.NET's standard switch: <c>ASPNETCORE_FORWARDEDHEADERS_ENABLED=true</c>.</summary>
    private static bool IsEnabledByEnvironment(IConfiguration configuration) =>
        string.Equals(configuration["FORWARDEDHEADERS_ENABLED"], "true", StringComparison.OrdinalIgnoreCase)
        || string.Equals(configuration["ASPNETCORE_FORWARDEDHEADERS_ENABLED"], "true", StringComparison.OrdinalIgnoreCase);

    [LoggerMessage(Level = LogLevel.Warning, Message = "{Warning}")]
    private static partial void LogLoopbackOnly(ILogger logger, string warning);
}
