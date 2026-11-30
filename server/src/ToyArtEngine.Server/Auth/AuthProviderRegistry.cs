using System.Text.RegularExpressions;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Auth;

/// <summary>
/// Every registered <see cref="IAuthProvider"/> by name (§9.3). Built once at startup: an invalid
/// or duplicate name stops startup with TAE8503.
/// </summary>
internal sealed partial class AuthProviderRegistry
{
    private readonly Dictionary<string, IAuthProvider> _providers = new(StringComparer.Ordinal);

    /// <summary>Indexes the providers; throws TAE8503 listing every bad or duplicate name.</summary>
    /// <param name="providers">Every provider registered in DI.</param>
    public AuthProviderRegistry(IEnumerable<IAuthProvider> providers)
    {
        ArgumentNullException.ThrowIfNull(providers);
        var problems = new List<string>();
        foreach (var provider in providers)
        {
            if (!NamePattern().IsMatch(provider.Name ?? ""))
            {
                problems.Add($"- IAuthProvider {provider.GetType().Name}: name \"{provider.Name}\" must match ^[a-z][a-z0-9-]{{0,31}}$");
            }
            else if (!_providers.TryAdd(provider.Name!, provider))
            {
                problems.Add($"- IAuthProvider {provider.GetType().Name}: name \"{provider.Name}\" is registered twice");
            }
        }

        if (problems.Count > 0)
        {
            throw ServerErrors.InvalidServerOptions(problems);
        }
    }

    /// <summary>Every registered name, sorted.</summary>
    public IEnumerable<string> Names => _providers.Keys.Order(StringComparer.Ordinal);

    /// <summary>The provider with this name, or null.</summary>
    /// <param name="name">The "provider" field of the login body.</param>
    /// <returns>The provider.</returns>
    public IAuthProvider? Find(string name) => _providers.GetValueOrDefault(name);

    [GeneratedRegex("^[a-z][a-z0-9-]{0,31}$", RegexOptions.CultureInvariant)]
    private static partial Regex NamePattern();
}
