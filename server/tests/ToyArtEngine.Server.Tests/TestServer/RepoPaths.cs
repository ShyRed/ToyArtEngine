namespace ToyArtEngine.Server.Tests.TestServer;

/// <summary>Paths inside the repository checkout, found by walking up from the test binary to <c>ToyArtEngine.slnx</c>.</summary>
internal static class RepoPaths
{
    private static readonly Lazy<string> RootPath = new(FindRoot);

    /// <summary>The repository root.</summary>
    public static string Root => RootPath.Value;

    /// <summary>A path under the repository root, from forward-slash segments.</summary>
    public static string Combine(string relative) =>
        Path.Combine(Root, relative.Replace('/', Path.DirectorySeparatorChar));

    private static string FindRoot()
    {
        for (var directory = new DirectoryInfo(AppContext.BaseDirectory); directory is not null; directory = directory.Parent)
        {
            if (File.Exists(Path.Combine(directory.FullName, "ToyArtEngine.slnx")))
            {
                return directory.FullName;
            }
        }

        throw new InvalidOperationException("ToyArtEngine.slnx not found above " + AppContext.BaseDirectory);
    }
}
