using System.Globalization;
using ToyArtEngine.Server.Bench;

// The server benchmarks of M18 §15.2. Usage:
//   dotnet run -c Release --project server/bench/ToyArtEngine.Server.Bench -- [--json <file>] [--filter <substring>]
// Prints one line per bench and, with --json, writes [{ "id": ..., "meanMs": ... }, ...] for
// tools/perf/bench_check.ts (which divides each mean by server/calibration's).
string? jsonPath = null;
string? filter = null;
for (var index = 0; index < args.Length; index++)
{
    switch (args[index])
    {
        case "--json" when index + 1 < args.Length:
            jsonPath = args[++index];
            break;
        case "--filter" when index + 1 < args.Length:
            filter = args[++index];
            break;
        default:
            Console.Error.WriteLine($"Unknown argument \"{args[index]}\". Usage: [--json <file>] [--filter <substring>]");
            return 2;
    }
}

var results = new List<BenchResult>();
foreach (var bench in BenchCatalog.All)
{
    // The calibration always runs: every other mean is divided by it.
    if (filter is not null && bench.Id != BenchCatalog.CalibrationId && !bench.Id.Contains(filter, StringComparison.Ordinal))
    {
        continue;
    }

    var measured = await bench.RunAsync().ConfigureAwait(false);
    results.AddRange(measured);
    foreach (var result in measured)
    {
        Console.WriteLine(string.Create(CultureInfo.InvariantCulture, $"{result.Id,-34} {result.MeanMs,12:0.0000} ms"));
    }
}

if (jsonPath is not null)
{
    await BenchResult.WriteJsonAsync(jsonPath, results).ConfigureAwait(false);
}

return 0;
