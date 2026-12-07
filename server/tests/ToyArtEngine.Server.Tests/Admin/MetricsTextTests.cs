using System.Diagnostics.Metrics;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Admin;
using ToyArtEngine.Server.Tests.Auth;
using Xunit;

namespace ToyArtEngine.Server.Tests.Admin;

/// <summary>SRV-18, M17 contract §8: the Prometheus text of the admin metrics route.</summary>
public sealed class MetricsTextTests
{
    [Fact]
    public void InstrumentsRenderInTheTextFormatSortedAndStable()
    {
        using var meter = new Meter("ToyArtEngine");
        var clock = new FakeClock();
        var uptime = new ServerUptime(clock);
        using var metrics = new MetricsText(meter, uptime, includeRuntime: false);
        var counter = meter.CreateCounter<long>("toyart.uploads.bytes", "By", "Bytes of accepted uploads.");
        var tagged = meter.CreateCounter<long>("toyart.auth.signins", "{signin}", "Sign-in attempts.");
        var upDown = meter.CreateUpDownCounter<long>("toyart.rooms.open", "{room}", "Open Rooms.");
        var histogram = meter.CreateHistogram<double>("toyart.room.tick.duration", "ms", "Duration of one Room Tick.");
        meter.CreateObservableGauge("toyart.connections.open", () => 3, "{connection}", "Open realtime connections.");
        counter.Add(100);
        counter.Add(28);
        tagged.Add(1, new KeyValuePair<string, object?>("result", "success"), new KeyValuePair<string, object?>("provider", "password"));
        tagged.Add(2, new KeyValuePair<string, object?>("provider", "password"), new KeyValuePair<string, object?>("result", "failure"));
        upDown.Add(2);
        upDown.Add(-1);
        histogram.Record(1.5);
        histogram.Record(2.5);
        clock.Advance(TimeSpan.FromSeconds(42.7));

        var text = metrics.Render();

        Assert.Equal(
            "# HELP toyart_auth_signins_total Sign-in attempts.\n" +
            "# TYPE toyart_auth_signins_total counter\n" +
            "toyart_auth_signins_total{provider=\"password\",result=\"failure\"} 2\n" +
            "toyart_auth_signins_total{provider=\"password\",result=\"success\"} 1\n" +
            "# HELP toyart_build_info The engine and protocol version of this server.\n" +
            "# TYPE toyart_build_info gauge\n" +
            $"toyart_build_info{{protocol=\"{ProtocolInfo.Version}\",version=\"{EngineVersion.Current}\"}} 1\n" +
            "# HELP toyart_connections_open Open realtime connections.\n" +
            "# TYPE toyart_connections_open gauge\n" +
            "toyart_connections_open 3\n" +
            "# HELP toyart_room_tick_duration_ms Duration of one Room Tick.\n" +
            "# TYPE toyart_room_tick_duration_ms summary\n" +
            "toyart_room_tick_duration_ms_count 2\n" +
            "toyart_room_tick_duration_ms_sum 4\n" +
            "# HELP toyart_rooms_open Open Rooms.\n" +
            "# TYPE toyart_rooms_open gauge\n" +
            "toyart_rooms_open 1\n" +
            "# HELP toyart_uploads_bytes_total Bytes of accepted uploads.\n" +
            "# TYPE toyart_uploads_bytes_total counter\n" +
            "toyart_uploads_bytes_total 128\n" +
            "# HELP toyart_uptime_seconds Seconds since the server started.\n" +
            "# TYPE toyart_uptime_seconds gauge\n" +
            "toyart_uptime_seconds 42\n",
            text);
        Assert.Equal(text, metrics.Render());
    }

    [Fact]
    public void AnotherMetersInstrumentsAreLeftOut()
    {
        using var engine = new Meter("ToyArtEngine");
        using var other = new Meter("ToyArtEngine"); // Another host in the same process.
        using var metrics = new MetricsText(engine, new ServerUptime(TimeProvider.System), includeRuntime: false);
        other.CreateCounter<long>("toyart.other").Add(1);

        Assert.DoesNotContain("toyart_other", metrics.Render(), StringComparison.Ordinal);
    }

    [Fact]
    public void LabelValuesAreEscaped()
    {
        using var meter = new Meter("ToyArtEngine");
        using var metrics = new MetricsText(meter, new ServerUptime(TimeProvider.System), includeRuntime: false);
        meter.CreateCounter<long>("toyart.test").Add(1, new KeyValuePair<string, object?>("code", "a\"b\\c\nd"));

        Assert.Contains("toyart_test_total{code=\"a\\\"b\\\\c\\nd\"} 1\n", metrics.Render(), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("toyart.room.tick.duration", "ms", 2, "toyart_room_tick_duration_ms")]
    [InlineData("toyart.uploads.bytes", "By", 0, "toyart_uploads_bytes_total")]
    [InlineData("toyart.uptime", "s", 1, "toyart_uptime_seconds")]
    [InlineData("toyart.rooms.active", "{room}", 1, "toyart_rooms_active")]
    [InlineData("dotnet.gc-heap.size", null, 1, "dotnet_gc_heap_size")]
    public void NamesFollowTheContract(string instrument, string? unit, int kind, string expected) =>
        Assert.Equal(expected, PrometheusText.NameOf(instrument, unit, (MetricKind)kind));

    [Theory]
    [InlineData(1.0, "1")]
    [InlineData(0.25, "0.25")]
    [InlineData(double.NaN, "NaN")]
    [InlineData(double.PositiveInfinity, "+Inf")]
    public void ValuesAreFormattedInvariantly(double value, string expected) =>
        Assert.Equal(expected, PrometheusText.FormatValue(value));
}
