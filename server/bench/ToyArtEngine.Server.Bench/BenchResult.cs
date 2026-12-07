using System.Diagnostics;
using System.Text.Json;

namespace ToyArtEngine.Server.Bench;

/// <summary>One bench's mean, as <c>tools/perf/bench_check.ts</c> reads it (M18 §15.1, §15.2).</summary>
/// <param name="Id">The bench id, <c>server/&lt;name&gt;</c>.</param>
/// <param name="MeanMs">The mean duration of one iteration in milliseconds.</param>
internal sealed record BenchResult(string Id, double MeanMs)
{
    /// <summary>Writes <paramref name="results"/> as a JSON array of <c>{ id, meanMs }</c> objects.</summary>
    /// <param name="path">The file.</param>
    /// <param name="results">The results, in run order.</param>
    /// <returns>A task.</returns>
    public static async Task WriteJsonAsync(string path, IReadOnlyList<BenchResult> results)
    {
        var directory = Path.GetDirectoryName(Path.GetFullPath(path));
        if (directory is not null)
        {
            Directory.CreateDirectory(directory);
        }

        var stream = File.Create(path);
        await using (stream.ConfigureAwait(false))
        {
            using var writer = new Utf8JsonWriter(stream, new JsonWriterOptions { Indented = true });
            writer.WriteStartArray();
            foreach (var result in results)
            {
                writer.WriteStartObject();
                writer.WriteString("id", result.Id);
                writer.WriteNumber("meanMs", result.MeanMs);
                writer.WriteEndObject();
            }

            writer.WriteEndArray();
            await writer.FlushAsync().ConfigureAwait(false);
        }
    }
}

/// <summary>A benchmark: one or more results from one setup.</summary>
internal interface IServerBench
{
    /// <summary>The id the <c>--filter</c> matches (the first result's id).</summary>
    string Id { get; }

    /// <summary>Sets up, warms up, measures and tears down.</summary>
    /// <returns>The results.</returns>
    Task<IReadOnlyList<BenchResult>> RunAsync();
}

/// <summary>Every server bench, in run order (the calibration first).</summary>
internal static class BenchCatalog
{
    /// <summary>The calibration bench's id.</summary>
    public const string CalibrationId = "server/calibration";

    /// <summary>The benches.</summary>
    public static IReadOnlyList<IServerBench> All { get; } =
        [new CalibrationBench(), new OpenWorldRoomBench(), new CriticalChunkBench()];

    /// <summary>The mean milliseconds of <paramref name="iterations"/> runs of <paramref name="body"/> after <paramref name="warmups"/> unmeasured ones.</summary>
    /// <param name="warmups">Runs before measuring.</param>
    /// <param name="iterations">Measured runs.</param>
    /// <param name="body">One iteration.</param>
    /// <returns>The mean in ms.</returns>
    public static double MeanMs(int warmups, int iterations, Action body)
    {
        ArgumentNullException.ThrowIfNull(body);
        for (var index = 0; index < warmups; index++)
        {
            body();
        }

        var started = Stopwatch.GetTimestamp();
        for (var index = 0; index < iterations; index++)
        {
            body();
        }

        return Stopwatch.GetElapsedTime(started).TotalMilliseconds / iterations;
    }
}
