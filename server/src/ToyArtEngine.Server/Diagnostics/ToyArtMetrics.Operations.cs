using System.Diagnostics.Metrics;

namespace ToyArtEngine.Server.Diagnostics;

/// <summary>
/// The M17 instruments (contract §8): Rooms, Players and connections as gauges read at scrape time,
/// backups and the audit log.
/// </summary>
public sealed partial class ToyArtMetrics
{
    /// <summary><c>toyart.rooms.active</c>: open Rooms (observable gauge, tag <c>kind</c>: <c>room</c> or <c>openWorld</c>).</summary>
    internal const string RoomsActive = "toyart.rooms.active";

    /// <summary><c>toyart.players.online</c>: Players with a live realtime connection, guest seats included (observable gauge).</summary>
    internal const string PlayersOnline = "toyart.players.online";

    /// <summary><c>toyart.connections.open</c>: open realtime connections (observable gauge).</summary>
    internal const string ConnectionsOpen = "toyart.connections.open";

    /// <summary><c>toyart.backups</c>: backups taken (tags <c>result</c>: <c>success</c>/<c>failure</c>, <c>trigger</c>: <c>scheduled</c>/<c>admin</c>).</summary>
    internal const string Backups = "toyart.backups";

    /// <summary><c>toyart.backup.duration</c>: duration of one backup, in ms.</summary>
    internal const string BackupDuration = "toyart.backup.duration";

    /// <summary><c>toyart.audit.entries</c>: audit entries written (tag <c>action</c>).</summary>
    internal const string AuditEntries = "toyart.audit.entries";

    private readonly OperationsInstruments _operations;
    private volatile OperationsSource? _operationsSource;

    /// <summary>The engine meter (the admin metrics text listens to it, M17 §8).</summary>
    internal Meter Meter => _roomTickLate.Meter;

    /// <summary>Records one backup on <c>toyart.backups</c> and its duration on <c>toyart.backup.duration</c>.</summary>
    /// <param name="success">False when the backup failed (TAE8515).</param>
    /// <param name="trigger"><c>"scheduled"</c> or <c>"admin"</c>.</param>
    /// <param name="milliseconds">How long it took.</param>
    internal void RecordBackup(bool success, string trigger, double milliseconds)
    {
        _operations.Backups.Add(
            1,
            new KeyValuePair<string, object?>("result", success ? "success" : "failure"),
            new KeyValuePair<string, object?>("trigger", trigger));
        _operations.BackupDuration.Record(milliseconds);
    }

    /// <summary>Records one audit entry on <c>toyart.audit.entries</c>.</summary>
    /// <param name="action">The action name (M17 §9.2).</param>
    internal void RecordAuditEntry(string action) =>
        _operations.AuditEntries.Add(1, new KeyValuePair<string, object?>("action", action));

    /// <summary>Sets where the Room, Player and connection gauges read their values (the admin services at start).</summary>
    /// <param name="roomsByKind">Returns the open Rooms per kind (<c>room</c>, <c>openWorld</c>).</param>
    /// <param name="playersOnline">Returns the Players with a live connection.</param>
    /// <param name="connectionsOpen">Returns the open realtime connections.</param>
    internal void ObserveOperations(Func<IReadOnlyList<KeyValuePair<string, int>>> roomsByKind, Func<int> playersOnline, Func<int> connectionsOpen) =>
        _operationsSource = new OperationsSource(roomsByKind, playersOnline, connectionsOpen);

    private Measurement<int>[] MeasureRooms()
    {
        if (_operationsSource is not { } source)
        {
            return [];
        }

        return source.RoomsByKind()
            .Select(pair => new Measurement<int>(pair.Value, new KeyValuePair<string, object?>("kind", pair.Key)))
            .ToArray();
    }

    private int MeasurePlayers() => _operationsSource?.PlayersOnline() ?? 0;

    private int MeasureConnections() => _operationsSource?.ConnectionsOpen() ?? 0;

    /// <summary>The callbacks of the gauges.</summary>
    private sealed record OperationsSource(
        Func<IReadOnlyList<KeyValuePair<string, int>>> RoomsByKind, Func<int> PlayersOnline, Func<int> ConnectionsOpen);

    /// <summary>The M17 instruments of one meter.</summary>
    private sealed class OperationsInstruments
    {
        public OperationsInstruments(Meter meter, ToyArtMetrics owner)
        {
            meter.CreateObservableGauge(RoomsActive, owner.MeasureRooms, "{room}", "Open Rooms by kind.");
            meter.CreateObservableGauge(PlayersOnline, owner.MeasurePlayers, "{player}", "Players with a live realtime connection, guest seats included.");
            meter.CreateObservableGauge(ConnectionsOpen, owner.MeasureConnections, "{connection}", "Open realtime connections.");
            Backups = meter.CreateCounter<long>(ToyArtMetrics.Backups, "{backup}", "Backups taken.");
            BackupDuration = meter.CreateHistogram<double>(ToyArtMetrics.BackupDuration, "ms", "Duration of one backup.");
            AuditEntries = meter.CreateCounter<long>(ToyArtMetrics.AuditEntries, "{entry}", "Audit entries written.");
        }

        public Counter<long> Backups { get; }

        public Histogram<double> BackupDuration { get; }

        public Counter<long> AuditEntries { get; }
    }
}
