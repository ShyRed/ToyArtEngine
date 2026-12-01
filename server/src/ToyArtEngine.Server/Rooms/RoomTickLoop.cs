using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Absolute tick deadlines (M09 contract §9.5): Tick <c>n</c> is due at <c>start + n × period</c>, so
/// timer jitter never accumulates. More than <see cref="MaxLatePeriods"/> periods behind, the schedule
/// restarts from now and counts a late reset instead of firing a burst of catch-up Ticks.
/// </summary>
internal sealed class TickSchedule
{
    /// <summary>How many periods a Tick may be late before the schedule resets.</summary>
    public const int MaxLatePeriods = 5;

    private double _startMs;
    private long _tick;

    /// <summary>Creates a schedule whose Tick 0 is at <paramref name="startMs"/>.</summary>
    /// <param name="periodMs">Milliseconds between Ticks (1000 / tick rate).</param>
    /// <param name="startMs">Monotonic ms of Tick 0.</param>
    public TickSchedule(double periodMs, double startMs)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(periodMs);
        PeriodMs = periodMs;
        _startMs = startMs;
    }

    /// <summary>Milliseconds between Ticks.</summary>
    public double PeriodMs { get; }

    /// <summary>How often the schedule was reset because it fell behind.</summary>
    public long LateResets { get; private set; }

    /// <summary>Call after each Tick: the delay until the next deadline.</summary>
    /// <param name="nowMs">Monotonic ms now (after the Tick ran).</param>
    /// <param name="late">True when this call reset the schedule.</param>
    /// <returns>Milliseconds to wait (0 when the next Tick is already due).</returns>
    public double Advance(double nowMs, out bool late)
    {
        _tick++;
        var deadline = _startMs + (_tick * PeriodMs);
        late = nowMs - deadline > MaxLatePeriods * PeriodMs;
        if (late)
        {
            LateResets++;
            _startMs = nowMs;
            _tick = 1;
            deadline = nowMs + PeriodMs;
        }

        return Math.Max(0, deadline - nowMs);
    }
}

/// <summary>
/// The tick loop of one Room (ADR 0070): one task per Room calls <see cref="Room.Tick"/> at the tick
/// rate on absolute deadlines of an injectable <see cref="TimeProvider"/>, records each Tick's
/// duration, and stops when the Room closes or the host stops. A Tick that throws is logged and the
/// loop goes on.
/// </summary>
internal static class RoomTickLoop
{
    /// <summary>Runs the loop until <paramref name="room"/> closes or <paramref name="stopping"/> fires.</summary>
    /// <param name="room">The Room.</param>
    /// <param name="tickRateHz">Ticks per second.</param>
    /// <param name="time">The clock (tests pass a manual one).</param>
    /// <param name="metrics">Tick duration and late-reset instruments.</param>
    /// <param name="logger">The Rooms logger.</param>
    /// <param name="stopping">Fires when the host stops.</param>
    /// <returns>The loop task (never faults).</returns>
    public static async Task RunAsync(Room room, int tickRateHz, TimeProvider time, ToyArtMetrics metrics, ILogger logger, CancellationToken stopping)
    {
        ArgumentNullException.ThrowIfNull(room);
        ArgumentNullException.ThrowIfNull(time);
        ArgumentNullException.ThrowIfNull(metrics);
        ArgumentNullException.ThrowIfNull(logger);
        var origin = time.GetTimestamp();
        var schedule = new TickSchedule(1000.0 / tickRateHz, 0);
        while (!stopping.IsCancellationRequested && !room.IsClosed)
        {
            var started = time.GetTimestamp();
            try
            {
                room.Tick(time.GetUtcNow().ToUnixTimeMilliseconds());
            }
#pragma warning disable CA1031 // A failing Tick must not stop the Room's loop; it is logged with its exception.
            catch (Exception exception)
#pragma warning restore CA1031
            {
                RoomsLog.TickFailed(logger, exception, room.Id, room.ServerTick);
            }

            metrics.RecordRoomTickDuration(time.GetElapsedTime(started).TotalMilliseconds);
            var delayMs = schedule.Advance(time.GetElapsedTime(origin).TotalMilliseconds, out var late);
            if (late)
            {
                metrics.RecordRoomTickLate();
            }

            try
            {
                await Task.Delay(TimeSpan.FromMilliseconds(delayMs), time, stopping).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }

        if (room.IsClosed)
        {
            // A Room closed with members still in it applies their leaves once more (Player saves).
            try
            {
                room.Tick(time.GetUtcNow().ToUnixTimeMilliseconds());
            }
#pragma warning disable CA1031 // The loop never faults; the final drain is logged like any Tick.
            catch (Exception exception)
#pragma warning restore CA1031
            {
                RoomsLog.TickFailed(logger, exception, room.Id, room.ServerTick);
            }
        }
    }
}
