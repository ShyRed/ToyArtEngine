using System.Diagnostics.CodeAnalysis;
using System.Reflection;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Health;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server;

/// <summary>Fluent engine configuration returned by <c>AddToyArtEngine</c> (M06 contract §4.1).</summary>
public sealed class ToyArtEngineBuilder
{
    internal ToyArtEngineBuilder(IServiceCollection services, IConfiguration configuration, IHostEnvironment environment)
    {
        Services = services;
        Configuration = configuration;
        Environment = environment;
    }

    /// <summary>The application's service collection.</summary>
    public IServiceCollection Services { get; }

    /// <summary>The application's configuration (the engine reads the "ToyArt" section).</summary>
    public IConfiguration Configuration { get; }

    /// <summary>The host environment (Development enables the dev proxy and other conveniences, S10).</summary>
    public IHostEnvironment Environment { get; }

    /// <summary>Serves the client from embedded resources whose names start with <paramref name="prefix"/> (§5.1).</summary>
    /// <param name="assembly">The assembly that embeds the built client, usually the Game server's own.</param>
    /// <param name="prefix">The logical-name prefix of the client files. Default <c>"toyart-client/"</c>.</param>
    /// <returns>This builder, for chaining.</returns>
    public ToyArtEngineBuilder UseEmbeddedClient(Assembly assembly, string prefix = "toyart-client/")
    {
        ArgumentNullException.ThrowIfNull(assembly);
        ArgumentNullException.ThrowIfNull(prefix);
        Services.RemoveAll<EmbeddedClientSource>();
        Services.AddSingleton(new EmbeddedClientSource(assembly, prefix));
        return this;
    }

    /// <summary>Adds a sign-in method (§9.3); same as registering <see cref="IAuthProvider"/> in DI.</summary>
    /// <typeparam name="TProvider">The provider type; resolved from DI as a singleton.</typeparam>
    /// <returns>This builder, for chaining.</returns>
    public ToyArtEngineBuilder AddAuthProvider<[DynamicallyAccessedMembers(DynamicallyAccessedMemberTypes.PublicConstructors)] TProvider>()
        where TProvider : class, IAuthProvider
    {
        Services.AddSingleton<IAuthProvider, TProvider>();
        return this;
    }

    /// <summary>Adds a <c>/readyz</c> check (§7); same as registering <see cref="IReadinessCheck"/> in DI.</summary>
    /// <typeparam name="TCheck">The check type; resolved from DI as a singleton.</typeparam>
    /// <returns>This builder, for chaining.</returns>
    public ToyArtEngineBuilder AddReadinessCheck<[DynamicallyAccessedMembers(DynamicallyAccessedMemberTypes.PublicConstructors)] TCheck>()
        where TCheck : class, IReadinessCheck
    {
        Services.AddSingleton<IReadinessCheck, TCheck>();
        return this;
    }
}
