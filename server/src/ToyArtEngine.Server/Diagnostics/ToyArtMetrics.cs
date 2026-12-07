using System.Diagnostics.Metrics;

namespace ToyArtEngine.Server.Diagnostics;

/// <summary>The engine's System.Diagnostics.Metrics instruments (meter "ToyArtEngine"), a DI singleton (§6.4).</summary>
/// <remarks>
/// Instrument names and tags are API. Export them with any OpenTelemetry exporter through
/// <c>AddMeter(ToyArtMetrics.MeterName)</c>; the engine itself references no OpenTelemetry package.
/// The engine's features record through the internal <c>Record…</c> methods.
/// </remarks>
public sealed partial class ToyArtMetrics
{
    /// <summary>The meter name; pass it to an OpenTelemetry <c>AddMeter</c> to export the engine's instruments.</summary>
    public const string MeterName = "ToyArtEngine";

    /// <summary><c>toyart.accounts.created</c>: Accounts created (tag <c>kind</c>: <c>guest</c>/<c>registered</c>).</summary>
    internal const string AccountsCreated = "toyart.accounts.created";

    /// <summary><c>toyart.auth.signins</c>: sign-in attempts (tags <c>provider</c>, <c>result</c>: <c>success</c>/<c>failure</c>/<c>locked</c>).</summary>
    internal const string SignIns = "toyart.auth.signins";

    /// <summary><c>toyart.auth.refreshes</c>: refresh attempts (tag <c>result</c>: <c>rotated</c>/<c>rejected</c>/<c>reused</c>).</summary>
    internal const string Refreshes = "toyart.auth.refreshes";

    /// <summary><c>toyart.uploads.bytes</c>: bytes of accepted uploads.</summary>
    internal const string UploadBytes = "toyart.uploads.bytes";

    /// <summary><c>toyart.uploads.rejected</c>: rejected uploads (tag <c>code</c>: the TAE code).</summary>
    internal const string UploadsRejected = "toyart.uploads.rejected";

    /// <summary><c>toyart.documents.saved</c>: Project Documents saved (tag <c>mode</c>: <c>files</c>/<c>database</c>).</summary>
    internal const string DocumentsSaved = "toyart.documents.saved";

    /// <summary><c>toyart.storage.migration.duration</c>: duration of one database migration, in ms.</summary>
    internal const string MigrationDuration = "toyart.storage.migration.duration";

    /// <summary><c>toyart.realtime.connections</c>: open realtime connections (up-down counter).</summary>
    internal const string RealtimeConnections = "toyart.realtime.connections";

    /// <summary><c>toyart.realtime.messages</c>: realtime messages (tags <c>direction</c>: <c>in</c>/<c>out</c>, <c>type</c>: the message name).</summary>
    internal const string RealtimeMessages = "toyart.realtime.messages";

    /// <summary><c>toyart.realtime.bytes</c>: realtime message bytes (tags <c>direction</c>, <c>type</c>).</summary>
    internal const string RealtimeBytes = "toyart.realtime.bytes";

    /// <summary><c>toyart.realtime.rejected</c>: rejected messages or parts (tag <c>reason</c>: <c>tooLarge</c>, <c>malformed</c>, <c>notOwner</c>, <c>rateLimited</c>, <c>componentTooLarge</c>, <c>tooManyComponents</c>).</summary>
    internal const string RealtimeRejected = "toyart.realtime.rejected";

    /// <summary><c>toyart.realtime.corrections</c>: Corrections sent (tag <c>reason</c>: <c>speed</c>, <c>teleport</c>, <c>outOfBounds</c>).</summary>
    internal const string RealtimeCorrections = "toyart.realtime.corrections";

    /// <summary><c>toyart.rooms.open</c>: open Rooms (up-down counter).</summary>
    internal const string RoomsOpen = "toyart.rooms.open";

    /// <summary><c>toyart.room.tick.duration</c>: duration of one Room Tick, in ms.</summary>
    internal const string RoomTickDuration = "toyart.room.tick.duration";

    /// <summary><c>toyart.room.tick.late</c>: tick schedules reset because a Room fell more than 5 periods behind.</summary>
    internal const string RoomTickLate = "toyart.room.tick.late";

    /// <summary><c>toyart.room.tick.phase.duration</c>: duration of one phase of one Room Tick, in ms (tag <c>phase</c>, M18 §5.4).</summary>
    internal const string RoomTickPhaseDuration = "toyart.room.tick.phase.duration";

    private readonly Counter<long> _accountsCreated;
    private readonly Counter<long> _signIns;
    private readonly Counter<long> _refreshes;
    private readonly Counter<long> _uploadBytes;
    private readonly Counter<long> _uploadsRejected;
    private readonly Counter<long> _documentsSaved;
    private readonly Histogram<double> _migrationDuration;
    private readonly UpDownCounter<long> _realtimeConnections;
    private readonly Counter<long> _realtimeMessages;
    private readonly Counter<long> _realtimeBytes;
    private readonly Counter<long> _realtimeRejected;
    private readonly Counter<long> _realtimeCorrections;
    private readonly UpDownCounter<long> _roomsOpen;
    private readonly Histogram<double> _roomTickDuration;
    private readonly Counter<long> _roomTickLate;
    private readonly Histogram<double> _roomTickPhaseDuration;

    /// <summary>Creates the meter and its instruments.</summary>
    /// <param name="meterFactory">The host's meter factory.</param>
    public ToyArtMetrics(IMeterFactory meterFactory)
    {
        ArgumentNullException.ThrowIfNull(meterFactory);
        var meter = meterFactory.Create(MeterName);
        _accountsCreated = meter.CreateCounter<long>(AccountsCreated, "{account}", "Accounts created.");
        _signIns = meter.CreateCounter<long>(SignIns, "{signin}", "Sign-in attempts.");
        _refreshes = meter.CreateCounter<long>(Refreshes, "{refresh}", "Refresh-token uses.");
        _uploadBytes = meter.CreateCounter<long>(UploadBytes, "By", "Bytes of accepted uploads.");
        _uploadsRejected = meter.CreateCounter<long>(UploadsRejected, "{upload}", "Rejected uploads.");
        _documentsSaved = meter.CreateCounter<long>(DocumentsSaved, "{document}", "Project Documents saved.");
        _migrationDuration = meter.CreateHistogram<double>(MigrationDuration, "ms", "Duration of one database migration.");
        _realtimeConnections = meter.CreateUpDownCounter<long>(RealtimeConnections, "{connection}", "Open realtime connections.");
        _realtimeMessages = meter.CreateCounter<long>(RealtimeMessages, "{message}", "Realtime messages.");
        _realtimeBytes = meter.CreateCounter<long>(RealtimeBytes, "By", "Bytes of realtime messages.");
        _realtimeRejected = meter.CreateCounter<long>(RealtimeRejected, "{message}", "Rejected realtime messages and parts.");
        _realtimeCorrections = meter.CreateCounter<long>(RealtimeCorrections, "{correction}", "Corrections of owned updates.");
        _roomsOpen = meter.CreateUpDownCounter<long>(RoomsOpen, "{room}", "Open Rooms.");
        _roomTickDuration = meter.CreateHistogram<double>(RoomTickDuration, "ms", "Duration of one Room Tick.");
        _roomTickLate = meter.CreateCounter<long>(RoomTickLate, "{reset}", "Room tick schedules reset after falling behind.");
        _roomTickPhaseDuration = meter.CreateHistogram<double>(RoomTickPhaseDuration, "ms", "Duration of one phase of one Room Tick.");
        _gameplay = new GameplayInstruments(meter);
        _generation = new GenerationInstruments(meter, CurrentCriticalQueueLength);
        _operations = new OperationsInstruments(meter, this);
    }

    /// <summary>Records <c>toyart.accounts.created</c>.</summary>
    /// <param name="kind"><c>"guest"</c> or <c>"registered"</c>.</param>
    internal void RecordAccountCreated(string kind) =>
        _accountsCreated.Add(1, new KeyValuePair<string, object?>("kind", kind));

    /// <summary>Records <c>toyart.auth.signins</c>.</summary>
    /// <param name="provider">The sign-in provider name, e.g. <c>"password"</c>.</param>
    /// <param name="result"><c>"success"</c>, <c>"failure"</c> or <c>"locked"</c>.</param>
    internal void RecordSignIn(string provider, string result) =>
        _signIns.Add(1, new KeyValuePair<string, object?>("provider", provider), new KeyValuePair<string, object?>("result", result));

    /// <summary>Records <c>toyart.auth.refreshes</c>.</summary>
    /// <param name="result"><c>"rotated"</c>, <c>"rejected"</c> or <c>"reused"</c>.</param>
    internal void RecordRefresh(string result) =>
        _refreshes.Add(1, new KeyValuePair<string, object?>("result", result));

    /// <summary>Records <c>toyart.uploads.bytes</c> for one accepted upload.</summary>
    /// <param name="bytes">The size of the stored file.</param>
    internal void RecordUploadBytes(long bytes) => _uploadBytes.Add(bytes);

    /// <summary>Records <c>toyart.uploads.rejected</c>.</summary>
    /// <param name="code">The TAE code of the rejection, e.g. <c>"TAE8802"</c>.</param>
    internal void RecordUploadRejected(string code) =>
        _uploadsRejected.Add(1, new KeyValuePair<string, object?>("code", code));

    /// <summary>Records <c>toyart.documents.saved</c>.</summary>
    /// <param name="mode"><c>"files"</c> or <c>"database"</c>.</param>
    internal void RecordDocumentSaved(string mode) =>
        _documentsSaved.Add(1, new KeyValuePair<string, object?>("mode", mode));

    /// <summary>Records <c>toyart.storage.migration.duration</c>.</summary>
    /// <param name="milliseconds">How long the migration took.</param>
    internal void RecordMigrationDuration(double milliseconds) => _migrationDuration.Record(milliseconds);

    /// <summary>Records <c>toyart.realtime.connections</c>.</summary>
    /// <param name="delta">+1 when a connection opens, -1 when it closes.</param>
    internal void RecordRealtimeConnections(int delta) => _realtimeConnections.Add(delta);

    /// <summary>Records one message on <c>toyart.realtime.messages</c> and its size on <c>toyart.realtime.bytes</c>.</summary>
    /// <param name="direction"><c>"in"</c> or <c>"out"</c>.</param>
    /// <param name="type">The message name, e.g. <c>"Snapshot"</c>.</param>
    /// <param name="bytes">The encoded size.</param>
    internal void RecordRealtimeMessage(string direction, string type, long bytes)
    {
        var directionTag = new KeyValuePair<string, object?>("direction", direction);
        var typeTag = new KeyValuePair<string, object?>("type", type);
        _realtimeMessages.Add(1, directionTag, typeTag);
        _realtimeBytes.Add(bytes, directionTag, typeTag);
    }

    /// <summary>Records <c>toyart.realtime.rejected</c>.</summary>
    /// <param name="reason"><c>"tooLarge"</c>, <c>"malformed"</c>, <c>"notOwner"</c>, <c>"rateLimited"</c>, <c>"componentTooLarge"</c> or <c>"tooManyComponents"</c>.</param>
    internal void RecordRealtimeRejected(string reason) =>
        _realtimeRejected.Add(1, new KeyValuePair<string, object?>("reason", reason));

    /// <summary>Records <c>toyart.realtime.corrections</c>.</summary>
    /// <param name="reason"><c>"speed"</c>, <c>"teleport"</c> or <c>"outOfBounds"</c>.</param>
    internal void RecordCorrection(string reason) =>
        _realtimeCorrections.Add(1, new KeyValuePair<string, object?>("reason", reason));

    /// <summary>Records <c>toyart.rooms.open</c>.</summary>
    /// <param name="delta">+1 when a Room opens, -1 when it closes.</param>
    internal void RecordRoomsOpen(int delta) => _roomsOpen.Add(delta);

    /// <summary>Records <c>toyart.room.tick.duration</c>.</summary>
    /// <param name="milliseconds">How long the Tick took.</param>
    internal void RecordRoomTickDuration(double milliseconds) => _roomTickDuration.Record(milliseconds);

    /// <summary>Records <c>toyart.room.tick.late</c>.</summary>
    internal void RecordRoomTickLate() => _roomTickLate.Add(1);

    /// <summary>Records <c>toyart.room.tick.phase.duration</c>.</summary>
    /// <param name="phase">The phase tag: one of <see cref="RoomTickProfiler.PhaseNames"/>.</param>
    /// <param name="milliseconds">How long the phase took in this Tick.</param>
    internal void RecordRoomTickPhaseDuration(string phase, double milliseconds) =>
        _roomTickPhaseDuration.Record(milliseconds, new KeyValuePair<string, object?>("phase", phase));
}
