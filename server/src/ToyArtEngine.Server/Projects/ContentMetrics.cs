using System.Diagnostics.Metrics;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Projects;

/// <summary>
/// The Project content instruments of §6.4 on the engine meter (<see cref="ToyArtMetrics.MeterName"/>):
/// <c>toyart.uploads.bytes</c>, <c>toyart.uploads.rejected</c> (tag <c>code</c>) and
/// <c>toyart.documents.saved</c> (tag <c>mode</c>). A DI singleton.
/// </summary>
internal sealed class ContentMetrics
{
    private readonly Counter<long> _uploadBytes;
    private readonly Counter<long> _uploadsRejected;
    private readonly Counter<long> _documentsSaved;

    /// <summary>Creates the instruments on the engine meter.</summary>
    /// <param name="meterFactory">The host's meter factory.</param>
    public ContentMetrics(IMeterFactory meterFactory)
    {
        ArgumentNullException.ThrowIfNull(meterFactory);
        var meter = meterFactory.Create(ToyArtMetrics.MeterName);
        _uploadBytes = meter.CreateCounter<long>("toyart.uploads.bytes", "By", "Bytes of stored uploads.");
        _uploadsRejected = meter.CreateCounter<long>("toyart.uploads.rejected", "{upload}", "Uploads rejected by validation.");
        _documentsSaved = meter.CreateCounter<long>("toyart.documents.saved", "{document}", "Project Documents saved or deleted.");
    }

    /// <summary>Records a stored upload.</summary>
    /// <param name="bytes">Its size.</param>
    public void UploadStored(long bytes) => _uploadBytes.Add(bytes);

    /// <summary>Records a rejected upload.</summary>
    /// <param name="code">The TAE code of the rejection.</param>
    public void UploadRejected(string code) => _uploadsRejected.Add(1, new KeyValuePair<string, object?>("code", code));

    /// <summary>Records a saved or deleted Project Document.</summary>
    /// <param name="mode">"files" or "database".</param>
    public void DocumentSaved(string mode) => _documentsSaved.Add(1, new KeyValuePair<string, object?>("mode", mode));
}
