using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server;
using ToyArtEngine.Server.Accounts;
using ToyArtEngine.Server.Assets;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Health;
using ToyArtEngine.Server.Hosting;
using ToyArtEngine.Server.Projects;
using ToyArtEngine.Server.Storage;

namespace Microsoft.AspNetCore.Builder;

/// <summary>Turns an ASP.NET Core host into a ToyArtEngine Game server (M06 contract §4).</summary>
/// <remarks>
/// This file only composes: each feature folder registers its services in its own <c>…Services.Add</c>
/// and maps its routes in its own <c>…Endpoints.Map</c>, so features never edit the composition.
/// </remarks>
public static class ToyArtEngineHostingExtensions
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

        // The configuration binder source generator intercepts Bind, so binding stays AOT safe.
        var options = services.AddOptions<ToyArtOptions>()
            .Bind(builder.Configuration.GetSection(ToyArtOptions.SectionName));
        if (configure is not null)
        {
            options.Configure(configure);
        }

        // Source-generated JSON metadata keeps minimal-API serialization Native AOT safe.
        services.ConfigureHttpJsonOptions(json =>
            json.SerializerOptions.TypeInfoResolverChain.Insert(0, ToyArtJsonContext.Default));

        services.AddMetrics();
        services.AddSingleton<ToyArtMetrics>();
        services.AddAuthentication();
        services.AddAuthorization();
        services.AddSingleton<IReadinessCheck, DatabaseReadinessCheck>();

        var engine = new ToyArtEngineBuilder(services, builder.Configuration, builder.Environment);
        StorageServices.Add(engine);
        AuthServices.Add(engine);
        AccountServices.Add(engine);
        ProjectServices.Add(engine);
        AssetServices.Add(engine);
        return engine;
    }

    /// <summary>
    /// Runs migrations, then adds the middleware (§4.2) and maps every engine endpoint. Call once,
    /// after Build() and before the Game's own endpoints.
    /// </summary>
    /// <param name="app">The built application.</param>
    /// <returns>The same application, for chaining.</returns>
    /// <exception cref="InvalidOperationException">AddToyArtEngine was not called before Build().</exception>
    /// <exception cref="ToyArtException">A migration failed or the database is newer than the server (S6).</exception>
    public static WebApplication MapToyArtEngine(this WebApplication app)
    {
        ArgumentNullException.ThrowIfNull(app);
        if (app.Services.GetService<ToyArtEngineMarker>() is null)
        {
            throw new InvalidOperationException("Call builder.AddToyArtEngine() before MapToyArtEngine()");
        }

        // 1. Migrations run synchronously; a failure stops startup (S6).
        app.Services.GetRequiredService<MigrationRunner>().Run();

        // 8. Authentication and authorization (steps 2-7 and 10 of §4.2 belong to the hosting stream).
        app.UseAuthentication();
        app.UseAuthorization();

        // 9. Engine endpoints, one Map per feature.
        HealthEndpoints.Map(app);
        AuthEndpoints.Map(app);
        AccountEndpoints.Map(app);
        ProjectEndpoints.Map(app);
        AssetEndpoints.Map(app);
        return app;
    }

    /// <summary>Marks a service collection that AddToyArtEngine has configured.</summary>
    private sealed class ToyArtEngineMarker;
}
