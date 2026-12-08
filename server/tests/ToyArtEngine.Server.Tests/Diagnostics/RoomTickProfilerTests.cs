using System.Diagnostics.Metrics;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Tests.Realtime;
using Xunit;

namespace ToyArtEngine.Server.Tests.Diagnostics;

/// <summary>M18 contract §5.4 (QA-07): the Room tick profiler's phases, rings and metric.</summary>
public sealed class RoomTickProfilerTests
{
    [Fact]
    public void EachPhaseIsChargedTheTimeUntilTheNextSwitch()
    {
        var clock = new ManualTimeProvider();
        var profiler = new RoomTickProfiler(time: clock);

        profiler.BeginTick(RoomTickPhase.Messages);
        clock.Advance(TimeSpan.FromMilliseconds(2));
        profiler.Enter(RoomTickPhase.Interest);
        clock.Advance(TimeSpan.FromMilliseconds(1));
        profiler.Enter(RoomTickPhase.Snapshots);
        clock.Advance(TimeSpan.FromMilliseconds(3));
        profiler.Enter(RoomTickPhase.Interest); // A second visit adds up.
        clock.Advance(TimeSpan.FromMilliseconds(1));
        profiler.Enter(RoomTickPhase.Other);
        clock.Advance(TimeSpan.FromMilliseconds(0.5));
        profiler.EndTick();

        var profile = profiler.Summarize();
        Assert.Equal(1, profile.Ticks);
        Assert.Equal(7.5, profile.Tick.MeanMs, 6);
        Assert.Equal(2, profile.Phases[(int)RoomTickPhase.Messages].MeanMs, 6);
        Assert.Equal(2, profile.Phases[(int)RoomTickPhase.Interest].MeanMs, 6);
        Assert.Equal(3, profile.Phases[(int)RoomTickPhase.Snapshots].MeanMs, 6);
        Assert.Equal(0.5, profile.Phases[(int)RoomTickPhase.Other].MeanMs, 6);
        Assert.Equal(0, profile.Phases[(int)RoomTickPhase.Persistence].MeanMs);
        Assert.Equal(profile.Tick.MeanMs, profile.Phases.Sum(phase => phase.MeanMs), 6);
    }

    [Fact]
    public void TheRingKeepsTheLast600TicksWithMeanP95AndMax()
    {
        var clock = new ManualTimeProvider();
        var profiler = new RoomTickProfiler(time: clock);
        RunTick(profiler, clock, TimeSpan.FromSeconds(1)); // Pushed out of the ring by the 600 below.
        for (var tick = 1; tick <= RoomTickProfiler.RingSize; tick++)
        {
            RunTick(profiler, clock, TimeSpan.FromTicks(tick * 100)); // 0.01 ms .. 6 ms
        }

        var profile = profiler.Summarize();
        Assert.Equal(RoomTickProfiler.RingSize, profile.Ticks);
        Assert.Equal(6, profile.Tick.MaxMs, 6);
        Assert.Equal(5.70, profile.Tick.P95Ms, 6); // Nearest rank: the 570th of 600.
        Assert.Equal(3.005, profile.Tick.MeanMs, 6);
        Assert.Equal(profile.Tick, profile.Phases[(int)RoomTickPhase.Simulation]);
    }

    [Fact]
    public void ATickThatNeverEndedIsDroppedAndAnEmptyRingIsZero()
    {
        var clock = new ManualTimeProvider();
        var profiler = new RoomTickProfiler(time: clock);
        Assert.Equal(new RoomTickStats(0, 0, 0), profiler.Summarize().Tick);

        profiler.BeginTick(RoomTickPhase.Messages);
        clock.Advance(TimeSpan.FromMilliseconds(40)); // The Tick threw: no EndTick.
        RunTick(profiler, clock, TimeSpan.FromMilliseconds(1));
        profiler.Enter(RoomTickPhase.Other); // Outside a Tick: ignored.
        profiler.EndTick();

        var profile = profiler.Summarize();
        Assert.Equal(1, profile.Ticks);
        Assert.Equal(1, profile.Tick.MaxMs, 6);
    }

    [Fact]
    public void EveryPhaseIsRecordedOnThePhaseMetric()
    {
        using var services = new ServiceCollection().AddMetrics().BuildServiceProvider();
        var factory = services.GetRequiredService<IMeterFactory>();
        using var recorder = new MetricRecorder(factory);
        var clock = new ManualTimeProvider();
        var profiler = new RoomTickProfiler(new ToyArtMetrics(factory), clock);

        profiler.BeginTick(RoomTickPhase.Messages);
        clock.Advance(TimeSpan.FromMilliseconds(1.5));
        profiler.Enter(RoomTickPhase.Snapshots);
        clock.Advance(TimeSpan.FromMilliseconds(2.5));
        profiler.EndTick();

        Assert.Equal(RoomTickProfiler.PhaseCount, recorder.Count(ToyArtMetrics.RoomTickPhaseDuration));
        Assert.Equal(1.5, recorder.Sum(ToyArtMetrics.RoomTickPhaseDuration, "phase=messages"), 6);
        Assert.Equal(2.5, recorder.Sum(ToyArtMetrics.RoomTickPhaseDuration, "phase=snapshots"), 6);
        Assert.Equal(0, recorder.Sum(ToyArtMetrics.RoomTickPhaseDuration, "phase=persistence"));
        Assert.Equal(["messages", "actions", "simulation", "interest", "snapshots", "persistence", "other"], RoomTickProfiler.PhaseNames);
    }

    [Fact]
    public async Task ARoomTickFillsItsProfileAndThePhaseMetric()
    {
        await using var kit = new RoomTestKit();
        var (player, client) = kit.Connect();
        var (room, joined) = kit.QuickJoin(player, client);
        RoomTestKit.Post(player, client, 1, kit.State(joined.PlayerNetId, 1, 0, 1));

        room.Tick(1050);
        room.Tick(1100);

        var profile = room.TickProfiler.Summarize();
        Assert.Equal(3, profile.Ticks); // The join's Tick, then two more.
        Assert.True(profile.Tick.MaxMs > 0);
        Assert.Equal(profile.Tick.MeanMs, profile.Phases.Sum(phase => phase.MeanMs), 6);
        Assert.Equal(3 * RoomTickProfiler.PhaseCount, kit.Metrics.Count(ToyArtMetrics.RoomTickPhaseDuration));
        Assert.True(kit.Metrics.Sum(ToyArtMetrics.RoomTickPhaseDuration, "phase=snapshots") > 0);
    }

    private static void RunTick(RoomTickProfiler profiler, ManualTimeProvider clock, TimeSpan duration)
    {
        profiler.BeginTick(RoomTickPhase.Simulation);
        clock.Advance(duration);
        profiler.EndTick();
    }
}
