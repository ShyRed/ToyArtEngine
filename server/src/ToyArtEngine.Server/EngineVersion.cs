using System.Reflection;

namespace ToyArtEngine.Server;

/// <summary>Exposes the version of the ToyArtEngine server assembly.</summary>
public static class EngineVersion
{
    /// <summary>
    /// The engine version without build metadata, e.g. <c>"0.1.0"</c> (a <c>+commit</c> suffix is removed).
    /// </summary>
    public static string Current { get; } = ReadVersion();

    private static string ReadVersion()
    {
        var informational = typeof(EngineVersion).Assembly
            .GetCustomAttribute<AssemblyInformationalVersionAttribute>()?
            .InformationalVersion;

        if (string.IsNullOrEmpty(informational))
        {
            return "0.0.0";
        }

        var metadataStart = informational.IndexOf('+', StringComparison.Ordinal);
        return metadataStart < 0 ? informational : informational[..metadataStart];
    }
}
