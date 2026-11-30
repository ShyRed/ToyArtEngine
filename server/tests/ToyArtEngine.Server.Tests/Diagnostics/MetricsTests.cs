using System.Diagnostics.Metrics;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Diagnostics;

/// <summary>SRV-19: the engine's instruments, their names, units and tags (the API of §6.4).</summary>
public sealed class MetricsTests
{
    [Fact]
    public void EveryInstrumentRecordsWithItsTags()
    {
        using var services = new ServiceCollection().AddMetrics().BuildServiceProvider();
        var factory = services.GetRequiredService<IMeterFactory>();
        var measurements = new List<(string Name, double Value, string Tags)>();
        using var listener = new MeterListener();
        listener.InstrumentPublished = (instrument, meterListener) =>
        {
            if (instrument.Meter.Name == ToyArtMetrics.MeterName && ReferenceEquals(instrument.Meter.Scope, factory))
            {
                meterListener.EnableMeasurementEvents(instrument);
            }
        };
        listener.SetMeasurementEventCallback<long>((instrument, value, tags, _) => measurements.Add((instrument.Name, value, Format(tags))));
        listener.SetMeasurementEventCallback<double>((instrument, value, tags, _) => measurements.Add((instrument.Name, value, Format(tags))));
        listener.Start();

        var metrics = new ToyArtMetrics(factory);
        metrics.RecordAccountCreated("guest");
        metrics.RecordSignIn("password", "locked");
        metrics.RecordRefresh("reused");
        metrics.RecordUploadBytes(1234);
        metrics.RecordUploadRejected("TAE8802");
        metrics.RecordDocumentSaved("files");
        metrics.RecordMigrationDuration(12.5);

        Assert.Equal(
            [
                ("toyart.accounts.created", 1d, "kind=guest"),
                ("toyart.auth.signins", 1d, "provider=password,result=locked"),
                ("toyart.auth.refreshes", 1d, "result=reused"),
                ("toyart.uploads.bytes", 1234d, ""),
                ("toyart.uploads.rejected", 1d, "code=TAE8802"),
                ("toyart.documents.saved", 1d, "mode=files"),
                ("toyart.storage.migration.duration", 12.5d, ""),
            ],
            measurements);
    }

    [Fact]
    public async Task StartupRecordsTheMigrationDuration()
    {
        var durations = new List<double>();
        using var listener = new MeterListener();
        listener.InstrumentPublished = (instrument, meterListener) =>
        {
            if (instrument.Meter.Name == ToyArtMetrics.MeterName && instrument.Name == "toyart.storage.migration.duration")
            {
                meterListener.EnableMeasurementEvents(instrument);
            }
        };
        listener.SetMeasurementEventCallback<double>((_, value, _, _) =>
        {
            lock (durations)
            {
                durations.Add(value);
            }
        });
        listener.Start();

        await using var app = await EngineApp.StartAsync();

        lock (durations)
        {
            Assert.NotEmpty(durations);
        }

        Assert.Same(app.Service<ToyArtMetrics>(), app.Service<ToyArtMetrics>());
    }

    private static string Format(ReadOnlySpan<KeyValuePair<string, object?>> tags)
    {
        var parts = new List<string>();
        foreach (var tag in tags)
        {
            parts.Add(tag.Key + "=" + tag.Value);
        }

        return string.Join(',', parts);
    }
}
