using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using ToyArtEngine.Server.Generation.Critical.BuiltIn;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Generation.Critical.Internal;

/// <summary>
/// Registers critical generation (M12 contract §4.1, §5.2, §6, §7): the Generator registry, the
/// Level Recipe source, the cache repository and the hosted generation service as
/// <see cref="ICriticalDataProvider"/>. Called by AddToyArtEngine; the built-in Generators and the
/// built-in output validator register here too.
/// </summary>
internal static class CriticalGenerationServices
{
    /// <summary>Adds the services of this feature.</summary>
    /// <param name="engine">The engine builder.</param>
    public static void Add(ToyArtEngineBuilder engine)
    {
        ArgumentNullException.ThrowIfNull(engine);
        var services = engine.Services;
        services.TryAddSingleton<CriticalGeneratorRegistry>();
        services.TryAddSingleton<ICriticalRecipeSource, CriticalRecipeSource>();
        services.TryAddSingleton<CriticalDataRepository>();
        services.TryAddSingleton<GeneratorPinRepository>();
        services.TryAddSingleton(TimeProvider.System);
        services.TryAddSingleton<IGeneratorPins, GeneratorPins>(); // Open World pins (M13 §14.2).
        services.TryAddSingleton<CriticalGenerationService>();
        services.TryAddSingleton<ICriticalDataProvider>(provider => provider.GetRequiredService<CriticalGenerationService>());

        // The built-in Generators (§8) and their output validator (§8.4).
        BuiltInCriticalGenerators.Add(services);
        services.TryAddEnumerable(ServiceDescriptor.Singleton<ICriticalOutputValidator, BuiltInOutputValidator>());

        // Hosted: built (and so the registry checked for TAE8942) at start; stopped before the Rooms.
        services.AddHostedService(provider => provider.GetRequiredService<CriticalGenerationService>());
    }
}
