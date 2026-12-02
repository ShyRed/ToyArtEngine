using System.Diagnostics.Metrics;

namespace ToyArtEngine.Server.Diagnostics;

/// <summary>The M12 instruments (contract §17): critical generation per step and the queue length.</summary>
public sealed partial class ToyArtMetrics
{
    /// <summary><c>toyart.critical.generations</c>: critical steps served (tags <c>generator</c>, <c>cache</c>: <c>hit</c> or <c>miss</c>).</summary>
    internal const string CriticalGenerations = "toyart.critical.generations";

    /// <summary><c>toyart.critical.generation.duration</c>: time one generated (cache miss) step took, in ms (tag <c>generator</c>).</summary>
    internal const string CriticalGenerationDuration = "toyart.critical.generation.duration";

    /// <summary><c>toyart.critical.queue.length</c>: Chunk requests waiting for a generation worker.</summary>
    internal const string CriticalQueueLength = "toyart.critical.queue.length";

    private readonly GenerationInstruments _generation;
    private Func<int>? _criticalQueueLength;

    /// <summary>Records one served critical step (<c>toyart.critical.generations</c>; a miss also records its duration).</summary>
    /// <param name="generator">The Critical Generator's name.</param>
    /// <param name="hit">True when the step came from the cache.</param>
    /// <param name="milliseconds">How long the Generator ran (misses only).</param>
    internal void RecordCriticalGeneration(string generator, bool hit, double milliseconds)
    {
        var generatorTag = new KeyValuePair<string, object?>("generator", generator);
        _generation.Generations.Add(1, generatorTag, new KeyValuePair<string, object?>("cache", hit ? "hit" : "miss"));
        if (!hit)
        {
            _generation.Duration.Record(milliseconds, generatorTag);
        }
    }

    /// <summary>Sets where <c>toyart.critical.queue.length</c> reads its value (the generation service).</summary>
    /// <param name="length">Returns the current queue length.</param>
    internal void ObserveCriticalQueue(Func<int> length) => _criticalQueueLength = length;

    private int CurrentCriticalQueueLength() => _criticalQueueLength?.Invoke() ?? 0;

    /// <summary>The M12 instruments of one meter.</summary>
    /// <param name="meter">The engine meter.</param>
    /// <param name="queueLength">Reads the queue length.</param>
    private sealed class GenerationInstruments(Meter meter, Func<int> queueLength)
    {
        public Counter<long> Generations { get; } = meter.CreateCounter<long>(CriticalGenerations, "{step}", "Critical steps served, from the cache or generated.");

        public Histogram<double> Duration { get; } = meter.CreateHistogram<double>(CriticalGenerationDuration, "ms", "Duration of one generated critical step.");

        public ObservableGauge<int> QueueLength { get; } = meter.CreateObservableGauge(CriticalQueueLength, queueLength, "{request}", "Chunk requests waiting for a generation worker.");
    }
}
