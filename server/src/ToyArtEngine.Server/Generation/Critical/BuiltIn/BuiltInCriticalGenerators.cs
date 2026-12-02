using Microsoft.Extensions.DependencyInjection;

namespace ToyArtEngine.Server.Generation.Critical.BuiltIn;

/// <summary>
/// The engine's built-in Critical Generators (M12 contract §8): <c>terrain@1</c>, <c>layout@1</c>
/// and <c>placements@1</c>. <c>AddToyArtEngine</c> registers them.
/// </summary>
internal static class BuiltInCriticalGenerators
{
    /// <summary>Registers the built-in Generators as singleton <see cref="ICriticalGenerator"/>s.</summary>
    /// <param name="services">The service collection.</param>
    public static void Add(IServiceCollection services)
    {
        services.AddCriticalGenerator<TerrainGenerator>();
        services.AddCriticalGenerator<LayoutGenerator>();
        services.AddCriticalGenerator<PlacementsGenerator>();
    }

    /// <summary>New instances of the built-in Generators, sorted by name (tests, the catalog file).</summary>
    /// <returns>layout, placements, terrain.</returns>
    public static IReadOnlyList<ICriticalGenerator> Create() =>
        [new LayoutGenerator(), new PlacementsGenerator(), new TerrainGenerator()];
}
