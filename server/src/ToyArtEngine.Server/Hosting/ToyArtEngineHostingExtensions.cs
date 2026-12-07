using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server;
using ToyArtEngine.Server.Accounts;
using ToyArtEngine.Server.Admin;
using ToyArtEngine.Server.Assets;
using ToyArtEngine.Server.Audit;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Backups;
using ToyArtEngine.Server.Client;
using ToyArtEngine.Server.Configuration;
using ToyArtEngine.Server.Dev;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Generation.Critical.Internal;
using ToyArtEngine.Server.Health;
using ToyArtEngine.Server.Hosting;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Projects;
using ToyArtEngine.Server.Projects.Archive;
using ToyArtEngine.Server.Realtime;
using ToyArtEngine.Server.Security;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.World;

namespace Microsoft.AspNetCore.Builder;

/// <summary>Turns an ASP.NET Core host into a ToyArtEngine Game server (M06 contract §4).</summary>
/// <remarks>
/// This file only composes: each feature folder registers its services in its own <c>…Services.Add</c>
/// and maps its routes in its own <c>…Endpoints.Map</c>, so features never edit the composition.
/// </remarks>
public static partial class ToyArtEngineHostingExtensions
{
    /// <summary>
    /// Registers options (bound from "ToyArt", then <paramref name="configure"/>, validated at startup),
    /// storage, auth, the Project and Asset stores, health checks, rate limits, compression, JSON
    /// metadata, logging and metrics. Call once, before Build().
    /// </summary>
    /// <param name="builder">The application builder; <c>WebApplication.CreateSlimBuilder</c> is enough.</param>
    /// <param name="configure">Optional changes applied after binding the "ToyArt" section.</param>
    /// <returns>The engine builder, for chaining engine-specific registrations.</returns>
    /// <exception cref="InvalidOperationException">AddToyArtEngine was already called on this builder.</exception>
    public static ToyArtEngineBuilder AddToyArtEngine(this WebApplicationBuilder builder, Action<ToyArtOptions>? configure = null)
    {
        ArgumentNullException.ThrowIfNull(builder);
        var services = builder.Services;
        if (services.Any(descriptor => descriptor.ServiceType == typeof(ToyArtEngineMarker)))
        {
            throw new InvalidOperationException("AddToyArtEngine was already called");
        }

        services.AddSingleton<ToyArtEngineMarker>();
        AddOptions(builder, configure);

        // Source-generated JSON metadata keeps minimal-API serialization Native AOT safe.
        services.ConfigureHttpJsonOptions(json =>
            json.SerializerOptions.TypeInfoResolverChain.Insert(0, ToyArtJsonContext.Default));

        // What the slim builder leaves out (§4.1): routing, auth, the rate limiter, compression.
        services.AddRouting();
        services.AddMetrics();
        services.AddSingleton<ToyArtMetrics>();
        services.AddAuthentication();
        services.AddAuthorization();
        services.AddResponseCompression(compression =>
        {
            compression.EnableForHttps = true;
            compression.MimeTypes = CompressedMimeTypes;
        });
        services.AddHsts(hsts => hsts.MaxAge = TimeSpan.FromDays(365));
        RateLimitSetup.Add(services);
        if (IsForwardedHeadersEnabled(builder))
        {
            services.Configure<ForwardedHeadersOptions>(forwarded =>
            {
                forwarded.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
                forwarded.KnownIPNetworks.Clear();
                forwarded.KnownProxies.Clear();
            });
        }

        services.AddSingleton<IReadinessCheck, DatabaseReadinessCheck>();
        if (builder.Environment.IsDevelopment())
        {
            // S10: the dev proxy and the Vite child process exist only in Development.
            services.AddSingleton<ViteDevProxy>();
            services.AddSingleton<ViteProcess>();
            services.AddHostedService(provider => provider.GetRequiredService<ViteProcess>());
        }

        var engine = new ToyArtEngineBuilder(services, builder.Configuration, builder.Environment);
        StorageServices.Add(engine);
        AuthServices.Add(engine);
        AccountServices.Add(engine);
        ProjectServices.Add(engine);
        AssetServices.Add(engine);
        RealtimeServices.Add(engine);
        GameplayServices.Add(engine);
        WorldServices.Add(services);
        PersistenceServices.Add(engine);
        CriticalGenerationServices.Add(engine);
        ToyArtEngine.Server.OpenWorld.Internal.OpenWorldServices.Add(services);
        services.AddToyArtAdmin();
        services.AddToyArtAudit();
        services.AddToyArtBackups();
        return engine;
    }

    /// <summary>
    /// Runs migrations, then adds the middleware (§4.2) and maps every engine endpoint. Call once,
    /// after Build() and before the Game's own endpoints.
    /// </summary>
    /// <param name="app">The built application.</param>
    /// <returns>The same application, for chaining.</returns>
    /// <exception cref="InvalidOperationException">AddToyArtEngine was not called before Build().</exception>
    /// <exception cref="ToyArtException">
    /// Invalid options (TAE8503), a missing signing key (TAE8501), unavailable storage (TAE8703), a failed
    /// migration (TAE8701) or a database newer than the server (TAE8702): startup stops (S6).
    /// </exception>
    public static WebApplication MapToyArtEngine(this WebApplication app)
    {
        ArgumentNullException.ThrowIfNull(app);
        if (app.Services.GetService<ToyArtEngineMarker>() is null)
        {
            throw new InvalidOperationException("Call builder.AddToyArtEngine() before MapToyArtEngine()");
        }

        // Before anything else: invalid options (TAE8503) and a missing signing key (TAE8501) stop startup.
        var options = app.Services.GetRequiredService<IOptions<ToyArtOptions>>().Value;
        app.Services.GetRequiredService<SigningKeyResolver>();
        var development = app.Environment.IsDevelopment();
        var logger = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger(ToyArtLogCategories.Server);

        // 1. Migrations run synchronously; a failure stops startup (S6).
        BackupRestore.RunBeforeMigrations(app.Services);
        app.Services.GetRequiredService<MigrationRunner>().Run();

        // 1b. The Game's handlers, tags and data tables (M10 §8.2); TAE8925 stops startup.
        GameplayServices.Validate(app.Services);

        // 2. Forwarded headers, only when the standard switch is on.
        if (IsForwardedHeadersEnabled(app.Configuration))
        {
            app.UseForwardedHeaders();
        }

        // 3. Unhandled exceptions become TAE8504 problems; 4. security headers on every response.
        app.UseMiddleware<UnhandledExceptionMiddleware>();
        app.UseMiddleware<SecurityHeadersMiddleware>();

        // 5. HSTS outside Development (HTTPS only, by ASP.NET's rule); 6. Brotli and gzip.
        if (!development && options.Security.Hsts)
        {
            app.UseHsts();
        }

        app.UseResponseCompression();

        // Routing runs here, so the steps below see the matched endpoint (rate-limit policies, fallback).
        app.UseRouting();

        // WebSockets in every environment: /ws (M09) everywhere, the HMR proxy in Development.
        app.UseWebSockets();

        // 8a, 7, 8b. Authentication runs before the rate limiter so toyart-account and toyart-upload
        // partition by Account id; authorization runs after it.
        app.UseAuthentication();
        app.UseRateLimiter();
        app.UseAuthorization();

        // 10. Requests no endpoint matched: TAE8505 for /api, else the dev proxy or the client files.
        var proxy = development ? app.Services.GetRequiredService<ViteDevProxy>() : null;
        var clientFiles = development ? null : CreateClientFiles(app, options, logger);
        app.Use(next => new ClientFallbackMiddleware(next, proxy, clientFiles).InvokeAsync);

        // 9. Engine endpoints, one Map per feature (executed at the end of the pipeline).
        HealthEndpoints.Map(app);
        AuthEndpoints.Map(app);
        AccountEndpoints.Map(app);
        ProjectEndpoints.Map(app);
        AssetEndpoints.Map(app);
        RealtimeEndpoints.Map(app);
        CriticalCatalogEndpoint.Map(app);
        ToyArtEngine.Server.OpenWorld.Internal.OpenWorldEndpoints.Map(app);
        ToyArtEngine.Server.OpenWorld.Internal.OpenWorldUpgradeEndpoint.Map(app);
        if (AdminRouteGroup.Create(app) is { } admin)
        {
            AdminEndpoints.Map(admin);
            AdminOperationEndpoints.MapOperations(admin);
            BackupEndpoints.Map(admin);
            ProjectArchiveEndpoints.Map(admin);
        }

        return app;
    }

    /// <summary>The media types the response compression middleware compresses (§4.2 step 6).</summary>
    internal static readonly string[] CompressedMimeTypes =
    [
        "text/plain", "text/html", "text/css", "text/javascript", "application/javascript", "application/json",
        "application/problem+json", "text/json", "application/wasm", "image/svg+xml", "model/gltf+json",
    ];

    private static void AddOptions(WebApplicationBuilder builder, Action<ToyArtOptions>? configure)
    {
        // The configuration binder source generator intercepts Bind, so binding stays AOT safe.
        var section = builder.Configuration.GetSection(ToyArtOptions.SectionName);
        var options = builder.Services.AddOptions<ToyArtOptions>().Bind(section);
        if (configure is not null)
        {
            options.Configure(configure);
        }

        options.ValidateOnStart();
        builder.Services.AddSingleton<IValidateOptions<ToyArtOptions>, ToyArtOptionsValidator>();
        builder.Services.AddSingleton<SigningKeyResolver>();

        // The log format is chosen before the container exists, from a snapshot of the same options.
        var snapshot = new ToyArtOptions();
        section.Bind(snapshot);
        configure?.Invoke(snapshot);
        ToyArtLogging.AddConsole(builder.Logging, ToyArtLogging.UsesJson(snapshot.Logging.Json, builder.Environment));
    }

    private static ClientFilesMiddleware? CreateClientFiles(WebApplication app, ToyArtOptions options, ILogger logger)
    {
        var provider = ClientFileProviders.Resolve(options, app.Environment, app.Services.GetService<EmbeddedClientSource>());
        if (provider is null)
        {
            var error = ServerErrors.NoClientFiles();
            LogNoClientFiles(logger, error.Code, error.What);
            return null;
        }

        return new ClientFilesMiddleware(provider);
    }

    private static bool IsForwardedHeadersEnabled(WebApplicationBuilder builder) => IsForwardedHeadersEnabled(builder.Configuration);

    /// <summary>ASP.NET's standard switch: <c>ASPNETCORE_FORWARDEDHEADERS_ENABLED=true</c>.</summary>
    private static bool IsForwardedHeadersEnabled(IConfiguration configuration) =>
        string.Equals(configuration["FORWARDEDHEADERS_ENABLED"], "true", StringComparison.OrdinalIgnoreCase)
        || string.Equals(configuration["ASPNETCORE_FORWARDEDHEADERS_ENABLED"], "true", StringComparison.OrdinalIgnoreCase);

    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} {What}")]
    private static partial void LogNoClientFiles(ILogger logger, string code, string what);

    /// <summary>Marks a service collection that AddToyArtEngine has configured.</summary>
    private sealed class ToyArtEngineMarker;
}
