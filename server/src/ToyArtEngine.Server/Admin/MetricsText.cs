using System.Diagnostics.Metrics;
using System.Globalization;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Admin;

/// <summary>
/// The text of <c>GET /api/admin/metrics</c> (M17 contract §8, SRV-18): one in-process
/// <see cref="MeterListener"/> over the engine meter (and the runtime meter <c>System.Runtime</c> when
/// present) aggregates in memory and renders Prometheus text through <see cref="PrometheusText"/>.
/// Counters and up-down counters sum their measurements; observable instruments and gauges keep the
/// last value, observed at scrape; histograms keep count and sum per tag set. No OpenTelemetry package.
/// </summary>
internal sealed class MetricsText : IDisposable
{
    /// <summary>The name of the .NET runtime meter.</summary>
    public const string RuntimeMeterName = "System.Runtime";

    private readonly Lock _gate = new();
    private readonly Lock _renderGate = new();
    private readonly MeterListener _listener = new();
    private readonly Dictionary<Instrument, Dictionary<string, Aggregate>> _series = [];
    private readonly Meter _engineMeter;
    private readonly ServerUptime _uptime;
    private readonly bool _includeRuntime;

    /// <summary>The DI constructor: the engine meter of this host plus the runtime meter.</summary>
    /// <param name="metrics">The engine's instruments.</param>
    /// <param name="uptime">The server start time.</param>
    public MetricsText(ToyArtMetrics metrics, ServerUptime uptime)
        : this((metrics ?? throw new ArgumentNullException(nameof(metrics))).Meter, uptime, includeRuntime: true)
    {
    }

    /// <summary>Starts listening to <paramref name="engineMeter"/>.</summary>
    /// <param name="engineMeter">The meter whose instruments are exported (only this instance: other hosts in the process have their own).</param>
    /// <param name="uptime">The server start time.</param>
    /// <param name="includeRuntime">Also export the <c>System.Runtime</c> meter (tests turn it off for stable output).</param>
    public MetricsText(Meter engineMeter, ServerUptime uptime, bool includeRuntime)
    {
        ArgumentNullException.ThrowIfNull(engineMeter);
        ArgumentNullException.ThrowIfNull(uptime);
        _engineMeter = engineMeter;
        _uptime = uptime;
        _includeRuntime = includeRuntime;
        _listener.InstrumentPublished = OnInstrumentPublished;
        _listener.MeasurementsCompleted = OnMeasurementsCompleted;
        _listener.SetMeasurementEventCallback<byte>((instrument, value, tags, _) => Record(instrument, value, tags));
        _listener.SetMeasurementEventCallback<short>((instrument, value, tags, _) => Record(instrument, value, tags));
        _listener.SetMeasurementEventCallback<int>((instrument, value, tags, _) => Record(instrument, value, tags));
        _listener.SetMeasurementEventCallback<long>((instrument, value, tags, _) => Record(instrument, value, tags));
        _listener.SetMeasurementEventCallback<float>((instrument, value, tags, _) => Record(instrument, value, tags));
        _listener.SetMeasurementEventCallback<double>((instrument, value, tags, _) => Record(instrument, value, tags));
        _listener.SetMeasurementEventCallback<decimal>((instrument, value, tags, _) => Record(instrument, (double)value, tags));
        _listener.Start();
    }

    /// <summary>Observes the observable instruments and renders every family, plus <c>toyart_build_info</c> and <c>toyart_uptime_seconds</c>.</summary>
    /// <returns>Prometheus text exposition 0.0.4.</returns>
    public string Render()
    {
        // Scrapes run one at a time. _gate is never held while observable callbacks run: they take
        // other locks (the Room manager's) whose holders record measurements, which take _gate.
        lock (_renderGate)
        {
            return RenderLocked();
        }
    }

    private string RenderLocked()
    {
        lock (_gate)
        {
            foreach (var (instrument, series) in _series)
            {
                if (instrument.IsObservable)
                {
                    series.Clear(); // Series that are no longer reported (a kind of Room that closed) disappear.
                }
            }
        }

        _listener.RecordObservableInstruments();
        var families = new List<MetricFamily>
        {
            new(
                "toyart_build_info",
                "The engine and protocol version of this server.",
                MetricKind.Gauge,
                [new MetricSeries([new("protocol", ProtocolInfo.Version.ToString(CultureInfo.InvariantCulture)), new("version", EngineVersion.Current)], 1)]),
            new("toyart_uptime_seconds", "Seconds since the server started.", MetricKind.Gauge, [new MetricSeries([], Math.Floor(_uptime.Uptime.TotalSeconds))]),
        };
        lock (_gate)
        {
            foreach (var (instrument, series) in _series)
            {
                var kind = KindOf(instrument);
                families.Add(new MetricFamily(
                    PrometheusText.NameOf(instrument.Name, instrument.Unit, kind),
                    instrument.Description ?? instrument.Name,
                    kind,
                    [.. series.Select(pair => new MetricSeries(pair.Value.Labels, pair.Value.Value, pair.Value.Count))]));
            }
        }

        return PrometheusText.Render(MergeByName(families));
    }

    /// <inheritdoc/>
    public void Dispose() => _listener.Dispose();

    private static MetricKind KindOf(Instrument instrument) => instrument switch
    {
        _ when IsHistogram(instrument) => MetricKind.Summary,
        _ when IsCounter(instrument) => MetricKind.Counter,
        _ => MetricKind.Gauge,
    };

    private static bool IsHistogram(Instrument instrument) => instrument.GetType().Name.StartsWith("Histogram", StringComparison.Ordinal);

    private static bool IsCounter(Instrument instrument) =>
        instrument.GetType().Name is var name && (name.StartsWith("Counter", StringComparison.Ordinal) || name.StartsWith("ObservableCounter", StringComparison.Ordinal));

    /// <summary>True for a synchronous counter or up-down counter, whose measurements are deltas to add up.</summary>
    private static bool Sums(Instrument instrument) =>
        !instrument.IsObservable && instrument.GetType().Name is var name &&
        (name.StartsWith("Counter", StringComparison.Ordinal) || name.StartsWith("UpDownCounter", StringComparison.Ordinal));

    /// <summary>Two instruments with one Prometheus name (another meter's) render as one family.</summary>
    private static IEnumerable<MetricFamily> MergeByName(List<MetricFamily> families) =>
        families.GroupBy(family => family.Name, StringComparer.Ordinal)
            .Select(group => group.Count() == 1 ? group.First() : group.First() with { Series = [.. group.SelectMany(family => family.Series)] });

    private void OnInstrumentPublished(Instrument instrument, MeterListener listener)
    {
        if (ReferenceEquals(instrument.Meter, _engineMeter) || (_includeRuntime && instrument.Meter.Name == RuntimeMeterName))
        {
            lock (_gate)
            {
                _series.TryAdd(instrument, []);
            }

            listener.EnableMeasurementEvents(instrument);
        }
    }

    private void OnMeasurementsCompleted(Instrument instrument, object? state)
    {
        lock (_gate)
        {
            _series.Remove(instrument);
        }
    }

    private void Record(Instrument instrument, double value, ReadOnlySpan<KeyValuePair<string, object?>> tags)
    {
        var labels = LabelsOf(tags);
        var key = string.Join('\u0001', labels.Select(label => label.Key + '\u0002' + label.Value));
        lock (_gate)
        {
            if (!_series.TryGetValue(instrument, out var series))
            {
                return;
            }

            if (!series.TryGetValue(key, out var aggregate))
            {
                aggregate = new Aggregate(labels);
                series[key] = aggregate;
            }

            if (IsHistogram(instrument))
            {
                aggregate.Count++;
                aggregate.Value += value;
            }
            else if (Sums(instrument))
            {
                aggregate.Value += value;
            }
            else
            {
                aggregate.Value = value;
            }
        }
    }

    private static KeyValuePair<string, string>[] LabelsOf(ReadOnlySpan<KeyValuePair<string, object?>> tags)
    {
        var labels = new KeyValuePair<string, string>[tags.Length];
        for (var index = 0; index < tags.Length; index++)
        {
            var value = tags[index].Value switch
            {
                null => "",
                IFormattable formattable => formattable.ToString(null, CultureInfo.InvariantCulture),
                var other => other.ToString() ?? "",
            };
            labels[index] = new KeyValuePair<string, string>(tags[index].Key, value);
        }

        Array.Sort(labels, (left, right) => string.CompareOrdinal(left.Key, right.Key));
        return labels;
    }

    /// <summary>The running value of one series.</summary>
    /// <param name="labels">Its labels, sorted by name.</param>
    private sealed class Aggregate(KeyValuePair<string, string>[] labels)
    {
        public KeyValuePair<string, string>[] Labels { get; } = labels;

        public double Value { get; set; }

        public long Count { get; set; }
    }
}
