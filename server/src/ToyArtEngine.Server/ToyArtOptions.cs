namespace ToyArtEngine.Server;

/// <summary>
/// Configuration for the ToyArtEngine server. Most values are placeholders until the
/// corresponding module is implemented; defaults follow the engine's design decisions.
/// </summary>
public sealed class ToyArtOptions
{
    /// <summary>The configuration section name used when binding from appsettings.json ("ToyArt").</summary>
    public const string SectionName = "ToyArt";

    /// <summary>
    /// Maximum concurrent players in one room-based level instance. Default 8.
    /// Developer-configurable; there is no hard cap.
    /// </summary>
    public int MaxPlayersPerRoom { get; set; } = 8;

    /// <summary>
    /// Maximum concurrent players in one shared open-world process. Default 64.
    /// Developer-configurable; there is no hard cap.
    /// </summary>
    public int MaxPlayersPerWorld { get; set; } = 64;

    /// <summary>Server simulation tick rate in ticks per second. Default 20.</summary>
    public int TickRateHz { get; set; } = 20;

    /// <summary>
    /// Edge length of one open-world chunk in meters (chunks are square in XZ, unbounded in Y). Default 64.
    /// </summary>
    public double ChunkSizeMeters { get; set; } = 64;

    /// <summary>
    /// Path of the SQLite database file that stores accounts, worlds, chunk edits and assets.
    /// Relative paths are resolved against the application's content root. Default "toyart.db".
    /// </summary>
    public string DatabasePath { get; set; } = "toyart.db";
}
