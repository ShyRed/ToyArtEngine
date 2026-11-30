using System.Reflection;

namespace ToyArtEngine.Server.Hosting;

/// <summary>
/// The embedded client registered by <see cref="ToyArtEngineBuilder.UseEmbeddedClient"/> (§5.1): the
/// assembly and the logical-name prefix of its client files. At most one is registered.
/// </summary>
/// <param name="Assembly">The assembly whose manifest resources hold the client files.</param>
/// <param name="Prefix">The logical-name prefix, e.g. <c>"toyart-client/"</c>.</param>
internal sealed record EmbeddedClientSource(Assembly Assembly, string Prefix);
