using System.Diagnostics.Metrics;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Tests.Accounts;
using ToyArtEngine.Server.Tests.Assets;
using ToyArtEngine.Server.Tests.Auth;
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
        metrics.RecordRealtimeConnections(1);
        metrics.RecordRealtimeMessage("in", "Ping", 12);
        metrics.RecordRealtimeRejected("notOwner");
        metrics.RecordCorrection("teleport");
        metrics.RecordRoomsOpen(1);
        metrics.RecordRoomTickDuration(0.75);
        metrics.RecordRoomTickLate();
        metrics.RecordRoomTickPhaseDuration("snapshots", 0.5);

        Assert.Equal(
            [
                ("toyart.accounts.created", 1d, "kind=guest"),
                ("toyart.auth.signins", 1d, "provider=password,result=locked"),
                ("toyart.auth.refreshes", 1d, "result=reused"),
                ("toyart.uploads.bytes", 1234d, ""),
                ("toyart.uploads.rejected", 1d, "code=TAE8802"),
                ("toyart.documents.saved", 1d, "mode=files"),
                ("toyart.storage.migration.duration", 12.5d, ""),
                ("toyart.realtime.connections", 1d, ""),
                ("toyart.realtime.messages", 1d, "direction=in,type=Ping"),
                ("toyart.realtime.bytes", 12d, "direction=in,type=Ping"),
                ("toyart.realtime.rejected", 1d, "reason=notOwner"),
                ("toyart.realtime.corrections", 1d, "reason=teleport"),
                ("toyart.rooms.open", 1d, ""),
                ("toyart.room.tick.duration", 0.75d, ""),
                ("toyart.room.tick.late", 1d, ""),
                ("toyart.room.tick.phase.duration", 0.5d, "phase=snapshots"),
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

    [Fact]
    public async Task ASignInAndAnUploadRecordTheirInstruments()
    {
        using var host = new AdminHost();
        var factory = host.Services.GetRequiredService<IMeterFactory>();
        var measurements = new List<(string Name, string Tags)>();
        using var listener = new MeterListener();
        listener.InstrumentPublished = (instrument, meterListener) =>
        {
            if (ReferenceEquals(instrument.Meter.Scope, factory) && instrument.Meter.Name == ToyArtMetrics.MeterName)
            {
                meterListener.EnableMeasurementEvents(instrument);
            }
        };
        listener.SetMeasurementEventCallback<long>((instrument, _, tags, _) =>
        {
            lock (measurements)
            {
                measurements.Add((instrument.Name, Format(tags)));
            }
        });
        listener.Start();

        await host.RegisterAsync("chief", AuthApi.GoodPassword, cancellationToken: TestContext.Current.CancellationToken);
        var admin = await host.LoginAsync("chief", AuthApi.GoodPassword, cancellationToken: TestContext.Current.CancellationToken);
        using var client = host.AuthorizedClient(admin.AccessToken);
        using var upload = await TestFiles.UploadAsync(client, TestFiles.NewFileName("png"), TestFiles.Png(4, 4));

        Assert.Equal(201, (int)upload.StatusCode);
        lock (measurements)
        {
            Assert.Contains(("toyart.accounts.created", "kind=registered"), measurements);
            Assert.Contains(("toyart.auth.signins", "provider=password,result=success"), measurements);
            Assert.Contains(measurements, measurement => measurement.Name == "toyart.uploads.bytes");
        }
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
