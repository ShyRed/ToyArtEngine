using System.Reflection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.FileProviders.Physical;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Primitives;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.Client;

/// <summary>
/// The sources of the built client (§5.1). Precedence: <c>ToyArt:Client:Directory</c> (a folder) &gt;
/// <c>UseEmbeddedClient(...)</c> &gt; none.
/// </summary>
internal static class ClientFileProviders
{
    /// <summary>The client files embedded in <paramref name="assembly"/> under the logical-name <paramref name="prefix"/>.</summary>
    /// <param name="assembly">The assembly with the embedded client (the DevHost embeds <c>apps/sandbox/dist</c> in Release).</param>
    /// <param name="prefix">The logical-name prefix, e.g. <c>"toyart-client/"</c>.</param>
    /// <returns>A read-only provider over the matching manifest resources.</returns>
    public static IFileProvider Embedded(Assembly assembly, string prefix) => new EmbeddedClientFileProvider(assembly, prefix);

    /// <summary>The client files of a folder; hidden and system files are never served.</summary>
    /// <param name="root">An absolute folder path that exists.</param>
    /// <returns>A provider over the folder.</returns>
    public static IFileProvider Directory(string root) => new PhysicalFileProvider(root, ExclusionFilters.Sensitive);

    /// <summary>The client source by precedence, or null when there is none (or the configured folder is missing).</summary>
    /// <param name="options">The engine options.</param>
    /// <param name="environment">The host environment (content root).</param>
    /// <param name="embedded">The embedded client registered by UseEmbeddedClient, or null.</param>
    /// <returns>The provider, or null.</returns>
    public static IFileProvider? Resolve(ToyArtOptions options, IHostEnvironment environment, EmbeddedClientSource? embedded)
    {
        ArgumentNullException.ThrowIfNull(options);
        ArgumentNullException.ThrowIfNull(environment);
        if (!string.IsNullOrWhiteSpace(options.Client.Directory))
        {
            var root = Path.GetFullPath(Path.Combine(environment.ContentRootPath, options.Client.Directory));
            return System.IO.Directory.Exists(root) ? Directory(root) : null;
        }

        if (embedded is not null)
        {
            var provider = new EmbeddedClientFileProvider(embedded.Assembly, embedded.Prefix);
            return provider.IsEmpty ? null : provider;
        }

        return null;
    }

    /// <summary>A hand-written provider over <c>GetManifestResourceNames()</c> (no extra package, Native AOT safe).</summary>
    private sealed class EmbeddedClientFileProvider : IFileProvider
    {
        private readonly Assembly _assembly;
        private readonly Dictionary<string, string> _resourceByPath = new(StringComparer.Ordinal);
        private readonly DateTimeOffset _lastModified = DateTimeOffset.UtcNow;

        public EmbeddedClientFileProvider(Assembly assembly, string prefix)
        {
            ArgumentNullException.ThrowIfNull(assembly);
            ArgumentNullException.ThrowIfNull(prefix);
            _assembly = assembly;
            foreach (var name in assembly.GetManifestResourceNames())
            {
                if (name.StartsWith(prefix, StringComparison.Ordinal) && name.Length > prefix.Length)
                {
                    _resourceByPath[name[prefix.Length..]] = name;
                }
            }
        }

        public bool IsEmpty => _resourceByPath.Count == 0;

        public IFileInfo GetFileInfo(string subpath)
        {
            var path = subpath.TrimStart('/');
            return _resourceByPath.TryGetValue(path, out var resource)
                ? new EmbeddedClientFile(_assembly, resource, Path.GetFileName(path), _lastModified)
                : new NotFoundFileInfo(subpath);
        }

        public IDirectoryContents GetDirectoryContents(string subpath) => NotFoundDirectoryContents.Singleton;

        public IChangeToken Watch(string filter) => NullChangeToken.Singleton;
    }

    private sealed class EmbeddedClientFile(Assembly assembly, string resource, string name, DateTimeOffset lastModified) : IFileInfo
    {
        private long? _length;

        public bool Exists => true;

        public long Length
        {
            get
            {
                if (_length is null)
                {
                    using var stream = CreateReadStream();
                    _length = stream.Length;
                }

                return _length.Value;
            }
        }

        public string? PhysicalPath => null;

        public string Name => name;

        public DateTimeOffset LastModified => lastModified;

        public bool IsDirectory => false;

        public Stream CreateReadStream() =>
            assembly.GetManifestResourceStream(resource)
            ?? throw new FileNotFoundException($"Embedded client resource \"{resource}\" disappeared.");
    }
}
