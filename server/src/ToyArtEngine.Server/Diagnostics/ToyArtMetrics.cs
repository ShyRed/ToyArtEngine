using System.Diagnostics.Metrics;

namespace ToyArtEngine.Server.Diagnostics;

/// <summary>The engine's System.Diagnostics.Metrics instruments (meter "ToyArtEngine"), a DI singleton (§6.4).</summary>
public sealed class ToyArtMetrics
{
    /// <summary>The meter name; pass it to an OpenTelemetry <c>AddMeter</c> to export the engine's instruments.</summary>
    public const string MeterName = "ToyArtEngine";

    private readonly Histogram<double> _migrationDuration;

    /// <summary>Creates the meter and its instruments.</summary>
    /// <param name="meterFactory">The host's meter factory.</param>
    public ToyArtMetrics(IMeterFactory meterFactory)
    {
        ArgumentNullException.ThrowIfNull(meterFactory);
        var meter = meterFactory.Create(MeterName);
        _migrationDuration = meter.CreateHistogram<double>("toyart.storage.migration.duration", "ms", "Duration of one database migration.");
    }

    /// <summary>Records <c>toyart.storage.migration.duration</c>.</summary>
    /// <param name="milliseconds">How long the migration took.</param>
    internal void RecordMigrationDuration(double milliseconds) => _migrationDuration.Record(milliseconds);
}
