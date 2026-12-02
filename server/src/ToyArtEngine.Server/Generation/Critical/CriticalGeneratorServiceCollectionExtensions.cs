using System.Diagnostics.CodeAnalysis;
using Microsoft.Extensions.DependencyInjection;

namespace ToyArtEngine.Server.Generation.Critical;

/// <summary>Registration of Critical Generators (M12 contract §4.1).</summary>
public static class CriticalGeneratorServiceCollectionExtensions
{
    /// <summary>
    /// Registers a Critical Generator as a singleton. Call after <c>AddToyArtEngine</c> (the built-in
    /// Generators are registered by it). Two Generators with the same name fail at start with TAE8942.
    /// </summary>
    /// <typeparam name="T">The Generator type.</typeparam>
    /// <param name="services">The service collection.</param>
    /// <returns>The same collection.</returns>
    public static IServiceCollection AddCriticalGenerator<
        [DynamicallyAccessedMembers(DynamicallyAccessedMemberTypes.PublicConstructors)] T>(
        this IServiceCollection services) where T : class, ICriticalGenerator
    {
        ArgumentNullException.ThrowIfNull(services);
        services.AddSingleton<ICriticalGenerator, T>();
        return services;
    }
}
