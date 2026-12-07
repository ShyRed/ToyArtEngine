namespace ToyArtEngine.Server.Bench;

/// <summary>
/// <c>server/calibration</c> (M18 §15.2): a fixed managed workload of about 5 ms, like the TypeScript
/// <c>calibration</c> bench (float math over an array, a 10,000-element sort, a dictionary fill). Every
/// other server bench's Calibrated Ratio divides by its mean, so runner speed cancels out.
/// </summary>
internal sealed class CalibrationBench : IServerBench
{
    private const int Length = 10_000;
    private readonly double[] _floats = new double[Length];
    private readonly int[] _ints = new int[Length];
    private double _sink;

    /// <inheritdoc/>
    public string Id => BenchCatalog.CalibrationId;

    /// <inheritdoc/>
    public Task<IReadOnlyList<BenchResult>> RunAsync()
    {
        var mean = BenchCatalog.MeanMs(warmups: 20, iterations: 200, Workload);
        return Task.FromResult<IReadOnlyList<BenchResult>>([new BenchResult(Id, mean)]);
    }

    /// <summary>One iteration; deterministic (a fixed LCG), so every run does the same work.</summary>
    private void Workload()
    {
        var seed = 12345u;
        for (var round = 0; round < 40; round++)
        {
            for (var index = 0; index < Length; index++)
            {
                var x = (index * 0.001) + round;
                _floats[index] = (Math.Sin(x) * Math.Cos(x * 0.5)) + Math.Sqrt(x + 1);
            }
        }

        for (var index = 0; index < Length; index++)
        {
            seed = (seed * 1664525u) + 1013904223u;
            _ints[index] = (int)(seed >> 8);
        }

        Array.Sort(_ints);
        var map = new Dictionary<int, double>(Length);
        for (var index = 0; index < Length; index++)
        {
            map[_ints[index]] = _floats[index];
        }

        _sink = map.Count + _floats[Length / 2] + _ints[Length / 2];
        GC.KeepAlive(_sink);
    }
}
