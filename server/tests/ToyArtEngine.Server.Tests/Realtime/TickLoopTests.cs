using System.Diagnostics.Metrics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Rooms;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>SRV-05, ADR 0070, M09 contract §9.5: absolute tick deadlines on an injectable clock, and a reset after falling 5 periods behind.</summary>
public sealed class TickLoopTests
{
    [Fact]
    public void DeadlinesAreAbsoluteSoJitterDoesNotAccumulate()
    {
        var schedule = new TickSchedule(50, 0);

        Assert.Equal(47, schedule.Advance(3, out _));
        Assert.Equal(45, schedule.Advance(55, out _));   // Tick 2 is due at 100, not at 55 + 50.
        Assert.Equal(0, schedule.Advance(160, out var late)); // Behind but within 5 periods: catch up at once.
        Assert.False(late);
        Assert.Equal(0, schedule.LateResets);
    }

    [Fact]
    public void MoreThanFivePeriodsLateResetsTheSchedule()
    {
        var schedule = new TickSchedule(50, 0);
        schedule.Advance(10, out _);

        Assert.Equal(0, schedule.Advance(350, out var notYet)); // Due at 100: 250 ms late is exactly 5 periods.
        Assert.False(notYet);
        Assert.Equal(50, schedule.Advance(460, out var late)); // Due at 150: 310 ms late.
        Assert.True(late);
        Assert.Equal(1, schedule.LateResets);
        Assert.Equal(40, schedule.Advance(520, out _)); // The new schedule: 510, 560, …
    }

    [Fact]
    public async Task TheLoopTicksTheRoomOnTheInjectedClockAndCountsLateResets()
    {
        await using var kit = new RoomTestKit();
        using var services = new ServiceCollection().AddMetrics().BuildServiceProvider();
        using var metrics = new MetricRecorder(services.GetRequiredService<IMeterFactory>());
        var clock = new ManualTimeProvider();
        var (player, client) = kit.Connect();
        kit.Manager.QuickJoin(player, client, new QuickJoin { RequestId = 1, Level = "level.test" });
        var room = player.Room!;
        using var stop = new CancellationTokenSource();

        var loop = RoomTickLoop.RunAsync(room, 20, clock, new ToyArtMetrics(services.GetRequiredService<IMeterFactory>()), NullLogger.Instance, stop.Token);
        await WaitUntil(() => room.ServerTick == 1 && clock.PendingTimers == 1);
        Assert.Single(client.Snapshots);

        clock.Advance(TimeSpan.FromMilliseconds(49));
        await Task.Delay(50, TestContext.Current.CancellationToken);
        Assert.Equal(1u, room.ServerTick);
        clock.Advance(TimeSpan.FromMilliseconds(1));
        await WaitUntil(() => room.ServerTick == 2 && clock.PendingTimers == 1);
        Assert.Equal(clock.GetUtcNow().ToUnixTimeMilliseconds(), client.LastSnapshot.ServerTimeMs);

        clock.Advance(TimeSpan.FromSeconds(1));
        await WaitUntil(() => metrics.Sum("toyart.room.tick.late") == 1);
        Assert.True(metrics.Count("toyart.room.tick.duration") >= 3);

        await stop.CancelAsync();
        await loop.WaitAsync(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);
    }

    [Fact]
    public async Task TheLoopEndsWhenTheRoomCloses()
    {
        await using var kit = new RoomTestKit(options => options.Realtime.EmptyRoomTimeout = TimeSpan.FromMilliseconds(100));
        var clock = new ManualTimeProvider();
        var (player, client) = kit.Connect();
        kit.Manager.QuickJoin(player, client, new QuickJoin { RequestId = 1, Level = "level.test" });
        var room = player.Room!;
        kit.Manager.Leave(player, new LeaveRoom { RequestId = 2 });
        using var services = new ServiceCollection().AddMetrics().BuildServiceProvider();

        var loop = RoomTickLoop.RunAsync(room, 20, clock, new ToyArtMetrics(services.GetRequiredService<IMeterFactory>()), NullLogger.Instance, CancellationToken.None);
        for (var step = 0; step < 10 && !loop.IsCompleted; step++)
        {
            await Task.Delay(20, TestContext.Current.CancellationToken);
            clock.Advance(TimeSpan.FromMilliseconds(50));
        }

        await loop.WaitAsync(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);
        Assert.True(room.IsClosed);
    }

    [Fact]
    public async Task StoppingTheHostDisconnectsEveryClientAndStopsTheRooms()
    {
        var app = await Hosting.EngineApp.StartAsync();
        try
        {
            var (client, _) = await RealtimeTestClient.ConnectGuestAsync(app);
            await using var _ = client;
            await client.QuickJoinAsync();
            var room = Assert.Single(app.Service<RoomManager>().Rooms);

            var stopping = app.App.StopAsync(TestContext.Current.CancellationToken);
            var disconnect = await client.ExpectAsync<Disconnect>();
            await stopping;

            Assert.Equal(DisconnectReason.ServerShutdown, disconnect.Reason);
            var tick = room.ServerTick;
            await Task.Delay(200, TestContext.Current.CancellationToken);
            Assert.Equal(tick, room.ServerTick);
        }
        finally
        {
            await app.DisposeAsync();
        }
    }

    private static async Task WaitUntil(Func<bool> condition)
    {
        var deadline = DateTime.UtcNow + TimeSpan.FromSeconds(5);
        while (!condition())
        {
            if (DateTime.UtcNow > deadline)
            {
                throw new TimeoutException("The condition did not become true.");
            }

            await Task.Delay(5, TestContext.Current.CancellationToken);
        }
    }
}

/// <summary>A <see cref="TimeProvider"/> whose time and timers move only when the test calls <see cref="Advance"/>.</summary>
internal sealed class ManualTimeProvider : TimeProvider
{
    private readonly Lock _gate = new();
    private readonly List<ManualTimer> _timers = [];
    private DateTimeOffset _now = new(2026, 12, 1, 12, 0, 0, TimeSpan.Zero);
    private long _ticks;

    /// <summary>Timers waiting to fire.</summary>
    public int PendingTimers
    {
        get
        {
            lock (_gate)
            {
                return _timers.Count;
            }
        }
    }

    /// <inheritdoc/>
    public override long TimestampFrequency => TimeSpan.TicksPerSecond;

    /// <inheritdoc/>
    public override DateTimeOffset GetUtcNow()
    {
        lock (_gate)
        {
            return _now;
        }
    }

    /// <inheritdoc/>
    public override long GetTimestamp()
    {
        lock (_gate)
        {
            return _ticks;
        }
    }

    /// <inheritdoc/>
    public override ITimer CreateTimer(TimerCallback callback, object? state, TimeSpan dueTime, TimeSpan period)
    {
        var timer = new ManualTimer(this, callback, state);
        timer.Change(dueTime, period);
        return timer;
    }

    /// <summary>Moves the clock and fires every timer that became due.</summary>
    public void Advance(TimeSpan by)
    {
        List<ManualTimer> due;
        lock (_gate)
        {
            _now += by;
            _ticks += by.Ticks;
            due = _timers.Where(timer => timer.DueTicks <= _ticks).ToList();
            foreach (var timer in due)
            {
                _timers.Remove(timer);
            }
        }

        foreach (var timer in due)
        {
            timer.Fire();
        }
    }

    private void Schedule(ManualTimer timer, long dueTicks)
    {
        List<ManualTimer>? fireNow = null;
        lock (_gate)
        {
            _timers.Remove(timer);
            timer.DueTicks = _ticks + dueTicks;
            if (dueTicks <= 0)
            {
                fireNow = [timer];
            }
            else
            {
                _timers.Add(timer);
            }
        }

        fireNow?.ForEach(entry => ThreadPool.QueueUserWorkItem(_ => entry.Fire()));
    }

    private void Cancel(ManualTimer timer)
    {
        lock (_gate)
        {
            _timers.Remove(timer);
        }
    }

    private sealed class ManualTimer(ManualTimeProvider owner, TimerCallback callback, object? state) : ITimer
    {
        public long DueTicks { get; set; }

        public bool Change(TimeSpan dueTime, TimeSpan period)
        {
            if (dueTime == Timeout.InfiniteTimeSpan)
            {
                owner.Cancel(this);
                return true;
            }

            owner.Schedule(this, dueTime.Ticks);
            return true;
        }

        public void Fire() => callback(state);

        public void Dispose() => owner.Cancel(this);

        public ValueTask DisposeAsync()
        {
            owner.Cancel(this);
            return ValueTask.CompletedTask;
        }
    }
}
