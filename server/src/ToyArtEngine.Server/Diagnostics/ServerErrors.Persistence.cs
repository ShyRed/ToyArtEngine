namespace ToyArtEngine.Server.Diagnostics;

/// <summary>Persistence and shutdown errors (M10 contract §15.2): writes, loads, the shutdown budget and the Edit Layer limit.</summary>
internal static partial class ServerErrors
{
    /// <summary>TAE8937: a persistence batch failed to write.</summary>
    public static ToyArtException PersistenceWriteFailed(string worldId, string problem) => new(
        ToyArtErrorCodes.PersistenceWriteFailed,
        "Persistence write failed",
        $"A batch of Game World \"{worldId}\" failed to write: {problem}.",
        "The writer commits each batch in one transaction and retries a failed one once; the Room keeps the records dirty.",
        "Check the database file's disk and permissions (ToyArt:Storage:DatabasePath).");

    /// <summary>TAE8938: a Game World or Player save failed to load.</summary>
    public static ToyArtException PersistenceLoadFailed(string what, string problem) => new(
        ToyArtErrorCodes.PersistenceLoadFailed,
        "Persistence load failed",
        $"{what} failed to load: {problem}; the Room runs without persistence for it.",
        "Nothing is written for a World that failed to load, so no saved state is overwritten.",
        "Check the database, then restart the server.");

    /// <summary>TAE8939: the graceful shutdown ran out of time.</summary>
    public static ToyArtException ShutdownIncomplete(TimeSpan budget, IEnumerable<string> unwritten) => new(
        ToyArtErrorCodes.ShutdownIncomplete,
        "Shutdown incomplete",
        $"The shutdown budget of {budget.TotalSeconds.ToString(System.Globalization.CultureInfo.InvariantCulture)} s passed before these were written: {string.Join(", ", unwritten)}.",
        "The host stops after ToyArt:Persistence:ShutdownTimeout even when writes are still queued.",
        "Raise ToyArt:Persistence:ShutdownTimeout, or check why the database is slow.");

    /// <summary>TAE8940: a Chunk has the most Edit ops it may have.</summary>
    public static ToyArtException EditLayerLimit(string chunk, int limit) => new(
        ToyArtErrorCodes.EditLayerLimit,
        "Edit Layer limit reached",
        $"Chunk {chunk} already has {limit.ToString(System.Globalization.CultureInfo.InvariantCulture)} Edit ops.",
        "Edit Layers are not compacted in M10; the limit keeps one Chunk from growing without bound.",
        "Raise ToyArt:Persistence:MaxEditOpsPerChunk, or place fewer Entities in one Chunk.");
}
