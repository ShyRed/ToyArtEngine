using System.Diagnostics.CodeAnalysis;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Generation.Critical.Internal;

/// <summary>
/// Every registered Critical Generator by name (M12 contract §4.1). Built once from the DI
/// registrations; two Generators with one name fail with TAE8942 when it is built (at host start,
/// since the hosted generation service depends on it).
/// </summary>
internal sealed class CriticalGeneratorRegistry
{
    private readonly Dictionary<string, ICriticalGenerator> _byName = new(StringComparer.Ordinal);

    /// <summary>Creates the registry.</summary>
    /// <param name="generators">The registered Generators.</param>
    /// <exception cref="ToyArtException">TAE8942: two Generators share a name, or a name is not camelCase of at most 64 characters.</exception>
    public CriticalGeneratorRegistry(IEnumerable<ICriticalGenerator> generators)
    {
        ArgumentNullException.ThrowIfNull(generators);
        foreach (var generator in generators)
        {
            if (!CriticalLimits.IsGeneratorName(generator.Name))
            {
                throw ServerErrors.InvalidCriticalGeneratorName(generator.Name ?? "", Describe(generator), CriticalLimits.MaxGeneratorNameLength);
            }

            if (_byName.TryGetValue(generator.Name, out var first))
            {
                throw ServerErrors.DuplicateCriticalGenerator(generator.Name, Describe(first), Describe(generator));
            }

            _byName.Add(generator.Name, generator);
        }

        All = [.. _byName.Values.OrderBy(generator => generator.Name, StringComparer.Ordinal)];
    }

    /// <summary>Every Generator, sorted by name (ordinal).</summary>
    public IReadOnlyList<ICriticalGenerator> All { get; }

    /// <summary>The Generator named <paramref name="name"/>.</summary>
    /// <param name="name">The Generator name.</param>
    /// <param name="generator">The Generator when registered.</param>
    /// <returns>False when no Generator has the name.</returns>
    public bool TryGet(string name, [NotNullWhen(true)] out ICriticalGenerator? generator) =>
        _byName.TryGetValue(name, out generator);

    /// <summary>
    /// The Generator registered as (<paramref name="name"/>, <paramref name="version"/>) (M13 §14.1).
    /// M13 seed: one version per name until stream B keys the registry by (name, version).
    /// </summary>
    /// <param name="name">The Generator name.</param>
    /// <param name="version">The Generator Version.</param>
    /// <param name="generator">The Generator when registered.</param>
    /// <returns>False when no Generator has that name and version.</returns>
    public bool TryGet(string name, int version, [NotNullWhen(true)] out ICriticalGenerator? generator)
    {
        if (_byName.TryGetValue(name, out generator) && generator.Version == version)
        {
            return true;
        }

        generator = null;
        return false;
    }

    /// <summary>The highest registered version of <paramref name="name"/>, or null when none (M13 §14.1).</summary>
    /// <param name="name">The Generator name.</param>
    /// <returns>The Generator, or null.</returns>
    public ICriticalGenerator? Latest(string name) => _byName.GetValueOrDefault(name);

    private static string Describe(ICriticalGenerator generator) =>
        generator.GetType().FullName ?? generator.GetType().Name;
}
