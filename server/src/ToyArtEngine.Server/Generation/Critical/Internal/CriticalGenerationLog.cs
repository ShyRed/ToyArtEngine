using Microsoft.Extensions.Logging;

namespace ToyArtEngine.Server.Generation.Critical.Internal;

/// <summary>The log messages of critical generation (M12 contract §17), category <c>ToyArtEngine.Generation</c>.</summary>
internal static partial class CriticalGenerationLog
{
    /// <summary>One step finished (Debug).</summary>
    [LoggerMessage(Level = LogLevel.Debug, Message = "Critical step {Step} ({Generator}@{Version}) of {Recipe} for Chunk {Chunk}: cache {Cache}, {Milliseconds} ms")]
    public static partial void StepFinished(ILogger logger, string step, string generator, int version, string recipe, string chunk, string cache, double milliseconds);

    /// <summary>One Chunk request finished (Debug).</summary>
    [LoggerMessage(Level = LogLevel.Debug, Message = "Critical Data of {Recipe} for Chunk {Chunk}: {Steps} steps, {CacheHits} from the cache, {Milliseconds} ms")]
    public static partial void ChunkFinished(ILogger logger, string recipe, string chunk, int steps, int cacheHits, double milliseconds);

    /// <summary>A step failed (Error, with the TAE code and the exception).</summary>
    [LoggerMessage(Level = LogLevel.Error, Message = "{Code} critical step {Step} ({Generator}@{Version}) of {Recipe}, seed {Seed}, Chunk {Chunk} failed: {Reason}")]
    public static partial void StepFailed(ILogger logger, Exception? exception, string code, string step, string generator, int version, string recipe, uint seed, string chunk, string reason);

    /// <summary>A request failed before any step ran (Error), e.g. an invalid Level Recipe.</summary>
    [LoggerMessage(Level = LogLevel.Error, Message = "{Code} Critical Data of {Recipe} for Chunk {Chunk} failed: {Reason}")]
    public static partial void RequestFailed(ILogger logger, string code, string recipe, string chunk, string reason);

    /// <summary>The janitor deleted stale rows of one Generator (Information).</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "Deleted {Rows} cached Critical Data rows of {Generator} that are not version {Version}")]
    public static partial void StaleRowsDeleted(ILogger logger, int rows, string generator, int version);

    /// <summary>The cache could not be read or written; generation goes on without it (Warning).</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "The Critical Data cache failed for step {Step} of {Recipe}: {Reason}")]
    public static partial void CacheFailed(ILogger logger, string step, string recipe, string reason);

    /// <summary>A Generator run was given up (timeout or superseded) but still runs on a thread-pool thread (Warning).</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "Critical Generator {Generator} still runs after its step was given up; {Runs} abandoned runs of it are running")]
    public static partial void RunAbandoned(ILogger logger, string generator, int runs);
}
