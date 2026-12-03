using System.Globalization;

namespace ToyArtEngine.Server.Configuration;

/// <summary>
/// The M13 part of <see cref="ToyArtOptionsValidator"/> (contract §11.3): <c>ToyArt:OpenWorld</c>.
/// Its problems go into one TAE8961 (checked after the TAE8503 problems of the other sections).
/// </summary>
internal static class OpenWorldOptionsValidation
{
    /// <summary>Every <c>OpenWorld</c> problem of <paramref name="options"/>, paths relative to the "ToyArt" section.</summary>
    /// <param name="options">The bound root options.</param>
    /// <returns>The problems; empty when valid.</returns>
    public static List<(string Path, string Message)> Collect(ToyArtOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);
        var problems = new List<(string Path, string Message)>();
        var openWorld = options.OpenWorld ?? new OpenWorldOptions();
        if (openWorld.ChunkEvictAfter < TimeSpan.FromSeconds(1))
        {
            problems.Add(("OpenWorld:ChunkEvictAfter", Format($"must be at least 1 s, got {openWorld.ChunkEvictAfter}")));
        }

        Range(problems, "OpenWorld:ActivationRadius", openWorld.ActivationRadius, 0, 4);
        Range(problems, "OpenWorld:RequestSlack", openWorld.RequestSlack, 0, 4);
        Range(problems, "OpenWorld:MaxQueuedRequests", openWorld.MaxQueuedRequests, 1, 1024);
        Range(problems, "OpenWorld:ChunkSlotsPerSecond", openWorld.ChunkSlotsPerSecond, 1, 1024);
        Range(problems, "OpenWorld:MaxChunkSlots", openWorld.MaxChunkSlots, 64, 1_048_576);
        Range(problems, "OpenWorld:ChunkBytesPerSecond", openWorld.ChunkBytesPerSecond, 16_384, 16_777_216);
        Range(problems, "OpenWorld:MaxChunkRepliesPerTick", openWorld.MaxChunkRepliesPerTick, 1, 64);
        if (openWorld.CompactEvery < 16)
        {
            problems.Add(("OpenWorld:CompactEvery", Format($"must be at least 16, got {openWorld.CompactEvery}")));
        }

        if (ParseEditPermission(openWorld.EditPermission) is null)
        {
            problems.Add((
                "OpenWorld:EditPermission",
                $"must be \"{OpenWorldOptions.PlayersEditPermission}\", \"{OpenWorldOptions.EditorsEditPermission}\" or \"{OpenWorldOptions.NoneEditPermission}\", got \"{openWorld.EditPermission}\""));
        }

        Range(problems, "OpenWorld:EditsPerSecond", openWorld.EditsPerSecond, 0, 1000);
        if (!(openWorld.MaxBrushRadius is >= 0.25 and <= OpenWorldOptions.MaxBrushRadiusLimit))
        {
            problems.Add(("OpenWorld:MaxBrushRadius", Format($"must be between 0.25 and {OpenWorldOptions.MaxBrushRadiusLimit} m, got {openWorld.MaxBrushRadius}")));
        }

        return problems;
    }

    /// <summary>The canonical <c>EditPermission</c> value (case-insensitive), or null when unknown.</summary>
    /// <param name="value">The configured value.</param>
    /// <returns>One of the <see cref="OpenWorldOptions"/> permission constants, or null.</returns>
    public static string? ParseEditPermission(string? value) => value?.ToUpperInvariant() switch
    {
        "PLAYERS" => OpenWorldOptions.PlayersEditPermission,
        "EDITORS" => OpenWorldOptions.EditorsEditPermission,
        "NONE" => OpenWorldOptions.NoneEditPermission,
        _ => null,
    };

    private static void Range(List<(string Path, string Message)> problems, string path, int value, int min, int max)
    {
        if (value < min || value > max)
        {
            problems.Add((path, Format($"must be between {min} and {max}, got {value}")));
        }
    }

    private static string Format(FormattableString text) => text.ToString(CultureInfo.InvariantCulture);
}
