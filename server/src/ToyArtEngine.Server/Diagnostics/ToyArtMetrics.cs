using System.Diagnostics.Metrics;

namespace ToyArtEngine.Server.Diagnostics;

/// <summary>The engine's System.Diagnostics.Metrics instruments (meter "ToyArtEngine"), a DI singleton (§6.4).</summary>
/// <remarks>
/// Instrument names and tags are API. Export them with any OpenTelemetry exporter through
/// <c>AddMeter(ToyArtMetrics.MeterName)</c>; the engine itself references no OpenTelemetry package.
/// The engine's features record through the internal <c>Record…</c> methods.
/// </remarks>
public sealed class ToyArtMetrics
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

    private readonly Counter<long> _accountsCreated;
    private readonly Counter<long> _signIns;
    private readonly Counter<long> _refreshes;
    private readonly Counter<long> _uploadBytes;
    private readonly Counter<long> _uploadsRejected;
    private readonly Counter<long> _documentsSaved;
    private readonly Histogram<double> _migrationDuration;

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
}
