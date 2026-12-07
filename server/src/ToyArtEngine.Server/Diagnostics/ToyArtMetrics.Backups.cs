using System.Diagnostics.Metrics;

namespace ToyArtEngine.Server.Diagnostics;

/// <summary>The M17 backup instruments (contract §8): <c>toyart.backups</c> and <c>toyart.backup.duration</c>.</summary>
public sealed partial class ToyArtMetrics
{
    /// <summary><c>toyart.backups</c>: backups taken (tags <c>result</c>: <c>success</c>/<c>failure</c>, <c>trigger</c>: <c>scheduled</c>/<c>admin</c>).</summary>
    internal const string Backups = "toyart.backups";

    /// <summary><c>toyart.backup.duration</c>: duration of one backup, in ms (tag <c>result</c>).</summary>
    internal const string BackupDuration = "toyart.backup.duration";

    private BackupInstruments? _backups;

    /// <summary>Records <c>toyart.backups</c> and <c>toyart.backup.duration</c> for one finished backup.</summary>
    /// <param name="result"><c>"success"</c> or <c>"failure"</c>.</param>
    /// <param name="trigger"><c>"scheduled"</c> or <c>"admin"</c>.</param>
    /// <param name="milliseconds">How long the backup took.</param>
    internal void RecordBackup(string result, string trigger, double milliseconds)
    {
        // Created on first use from the meter of an existing instrument, so the constructor stays untouched.
        var instruments = LazyInitializer.EnsureInitialized(ref _backups, () => new BackupInstruments(_accountsCreated.Meter));
        var resultTag = new KeyValuePair<string, object?>("result", result);
        instruments.Backups.Add(1, resultTag, new KeyValuePair<string, object?>("trigger", trigger));
        instruments.Duration.Record(milliseconds, resultTag);
    }

    private sealed class BackupInstruments(Meter meter)
    {
        public Counter<long> Backups { get; } = meter.CreateCounter<long>(ToyArtMetrics.Backups, "{backup}", "Backups taken.");

        public Histogram<double> Duration { get; } = meter.CreateHistogram<double>(BackupDuration, "ms", "Duration of one backup.");
    }
}
