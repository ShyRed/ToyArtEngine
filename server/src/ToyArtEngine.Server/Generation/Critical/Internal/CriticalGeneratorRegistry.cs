using System.Diagnostics.CodeAnalysis;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Generation.Critical.Internal;

/// <summary>
/// Every registered Critical Generator by (name, Generator Version) (M12 contract §4.1, M13 §14.1,
/// ADR 0090): a server may register several versions of one Generator (<c>terrain@1</c> and
/// <c>terrain@2</c>) so pinned Open Worlds keep generating with the old one. Built once from the DI
/// registrations; two Generators with the same name and version fail with TAE8942 when it is built
/// (at host start, since the hosted generation service depends on it).
/// </summary>
internal sealed class CriticalGeneratorRegistry
{
    private readonly Dictionary<(string Name, int Version), ICriticalGenerator> _byVersion = [];
    private readonly Dictionary<string, ICriticalGenerator> _latest = new(StringComparer.Ordinal);

    /// <summary>Creates the registry.</summary>
    /// <param name="generators">The registered Generators.</param>
    /// <exception cref="ToyArtException">TAE8942: two Generators share a name and version, or a name is not camelCase of at most 64 characters.</exception>
    public CriticalGeneratorRegistry(IEnumerable<ICriticalGenerator> generators)
    {
        ArgumentNullException.ThrowIfNull(generators);
        foreach (var generator in generators)
        {
            if (!CriticalLimits.IsGeneratorName(generator.Name))
            {
                throw ServerErrors.InvalidCriticalGeneratorName(generator.Name ?? "", Describe(generator), CriticalLimits.MaxGeneratorNameLength);
            }

            if (_byVersion.TryGetValue((generator.Name, generator.Version), out var first))
            {
                throw ServerErrors.DuplicateCriticalGenerator(generator.Name, Describe(first), Describe(generator));
            }

            _byVersion.Add((generator.Name, generator.Version), generator);
            if (!_latest.TryGetValue(generator.Name, out var latest) || latest.Version < generator.Version)
            {
                _latest[generator.Name] = generator;
            }
        }

        All = [.. _byVersion.Values.OrderBy(generator => generator.Name, StringComparer.Ordinal).ThenBy(generator => generator.Version)];
        LatestVersions = [.. _latest.Values.OrderBy(generator => generator.Name, StringComparer.Ordinal)];
    }

    /// <summary>Every registered Generator Version, sorted by name (ordinal), then version.</summary>
    public IReadOnlyList<ICriticalGenerator> All { get; }

    /// <summary>The highest version of every Generator name, sorted by name.</summary>
    public IReadOnlyList<ICriticalGenerator> LatestVersions { get; }

    /// <summary>The highest registered version of the Generator named <paramref name="name"/>.</summary>
    /// <param name="name">The Generator name.</param>
    /// <param name="generator">The Generator when registered.</param>
    /// <returns>False when no Generator has the name.</returns>
    public bool TryGet(string name, [NotNullWhen(true)] out ICriticalGenerator? generator) =>
        _latest.TryGetValue(name, out generator);

    /// <summary>The Generator registered as (<paramref name="name"/>, <paramref name="version"/>) (M13 §14.1).</summary>
    /// <param name="name">The Generator name.</param>
    /// <param name="version">The Generator Version.</param>
    /// <param name="generator">The Generator when registered.</param>
    /// <returns>False when no Generator has that name and version.</returns>
    public bool TryGet(string name, int version, [NotNullWhen(true)] out ICriticalGenerator? generator) =>
        _byVersion.TryGetValue((name, version), out generator);

    /// <summary>True when (<paramref name="name"/>, <paramref name="version"/>) is registered (the cache janitor keeps its rows).</summary>
    /// <param name="name">The Generator name.</param>
    /// <param name="version">The Generator Version.</param>
    /// <returns>Whether it is registered.</returns>
    public bool IsRegistered(string name, int version) => _byVersion.ContainsKey((name, version));

    /// <summary>The highest registered version of <paramref name="name"/>, or null when none (M13 §14.1).</summary>
    /// <param name="name">The Generator name.</param>
    /// <returns>The Generator, or null.</returns>
    public ICriticalGenerator? Latest(string name) => _latest.GetValueOrDefault(name);

    private static string Describe(ICriticalGenerator generator) =>
        generator.GetType().FullName ?? generator.GetType().Name;
}
