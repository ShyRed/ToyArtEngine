namespace ToyArtEngine.Server.Diagnostics;

/// <summary>
/// The phases of a Room Tick (M18 contract §5.4). Every moment of a Tick belongs to exactly one
/// phase, so the phase durations of a Tick add up to the Tick's duration.
/// </summary>
internal enum RoomTickPhase
{
    /// <summary>The inbox (joins, leaves, owned updates, requests) and the grace windows.</summary>
    Messages,

    /// <summary>Game Actions: timeouts, inventory events, the Rule Handlers' deferred work.</summary>
    Actions,

    /// <summary>Delegation, idle holds, the Level flow, and the kit: Spawners, respawns, World Transformations, Flags.</summary>
    Simulation,

    /// <summary>Interest Management: the Chunk index and each member's relevant Entities.</summary>
    Interest,

    /// <summary>Building, validating and queueing each member's Snapshot.</summary>
    Snapshots,

    /// <summary>Persistence flushes, Edit Layer sync, compaction and edit quotas.</summary>
    Persistence,

    /// <summary>Everything else: Critical Data previews, Open World Chunk slots, the empty-Room close.</summary>
    Other,
}

/// <summary>Mean, 95th percentile and maximum of a duration over the profiler's ring, in ms.</summary>
/// <param name="MeanMs">The mean.</param>
/// <param name="P95Ms">The 95th percentile (nearest rank).</param>
/// <param name="MaxMs">The maximum.</param>
internal readonly record struct RoomTickStats(double MeanMs, double P95Ms, double MaxMs);

/// <summary>A summary of the last Ticks of one Room.</summary>
/// <param name="Ticks">How many Ticks the ring holds (at most <see cref="RoomTickProfiler.RingSize"/>).</param>
/// <param name="Tick">The whole Tick.</param>
/// <param name="Phases">One entry per <see cref="RoomTickPhase"/>, indexed by the phase.</param>
internal sealed record RoomTickProfile(int Ticks, RoomTickStats Tick, IReadOnlyList<RoomTickStats> Phases);

/// <summary>
/// Measures the phases of one Room's Ticks (M18 contract §5.4) with monotonic timestamps into fixed
/// rings of <see cref="RingSize"/> Ticks, and records each phase on
/// <c>toyart.room.tick.phase.duration</c>. Used only on the Room's tick thread; nothing allocates
/// while a Tick is measured. <see cref="Summarize"/> (an admin read) sorts a copy of the ring.
/// </summary>
internal sealed class RoomTickProfiler
{
    /// <summary>The Ticks the ring keeps: 30 s at 20 Hz.</summary>
    public const int RingSize = 600;

    /// <summary>The number of phases.</summary>
    public const int PhaseCount = (int)RoomTickPhase.Other + 1;

    private readonly TimeProvider _time;
    private readonly ToyArtMetrics? _metrics;
    private readonly double[] _tickMs = new double[RingSize];
    private readonly double[] _phaseMs = new double[RingSize * PhaseCount];
    private readonly double[] _current = new double[PhaseCount];
    private RoomTickPhase _phase;
    private long _tickStarted;
    private long _phaseStarted;
    private bool _measuring;
    private int _next;
    private int _count;

    /// <summary>Creates a profiler.</summary>
    /// <param name="metrics">Where the phase durations are recorded; null records nothing (tests, benchmarks).</param>
    /// <param name="time">The monotonic clock; default the system clock (<c>Stopwatch.GetTimestamp</c>).</param>
    public RoomTickProfiler(ToyArtMetrics? metrics = null, TimeProvider? time = null)
    {
        _metrics = metrics;
        _time = time ?? TimeProvider.System;
    }

    /// <summary>The metric tag of each phase, indexed by <see cref="RoomTickPhase"/>.</summary>
    public static IReadOnlyList<string> PhaseNames { get; } =
        ["messages", "actions", "simulation", "interest", "snapshots", "persistence", "other"];

    /// <summary>How many Ticks the ring holds.</summary>
    public int Count => _count;

    /// <summary>Starts measuring a Tick in <paramref name="first"/>; a Tick that never ended (it threw) is dropped.</summary>
    /// <param name="first">The phase the Tick starts in.</param>
    public void BeginTick(RoomTickPhase first)
    {
        Array.Clear(_current);
        _tickStarted = _time.GetTimestamp();
        _phaseStarted = _tickStarted;
        _phase = first;
        _measuring = true;
    }

    /// <summary>Charges the time since the last switch to the current phase and continues in <paramref name="phase"/>.</summary>
    /// <param name="phase">The next phase (may be the current one).</param>
    public void Enter(RoomTickPhase phase)
    {
        if (!_measuring)
        {
            return;
        }

        var now = _time.GetTimestamp();
        _current[(int)_phase] += MillisecondsBetween(_phaseStarted, now);
        _phaseStarted = now;
        _phase = phase;
    }

    /// <summary>Ends the Tick: stores its phases and total in the rings and records the phase metric.</summary>
    public void EndTick()
    {
        if (!_measuring)
        {
            return;
        }

        var now = _time.GetTimestamp();
        _current[(int)_phase] += MillisecondsBetween(_phaseStarted, now);
        _measuring = false;
        _tickMs[_next] = MillisecondsBetween(_tickStarted, now);
        Array.Copy(_current, 0, _phaseMs, _next * PhaseCount, PhaseCount);
        _next = (_next + 1) % RingSize;
        _count = Math.Min(_count + 1, RingSize);
        if (_metrics is { } metrics)
        {
            for (var phase = 0; phase < PhaseCount; phase++)
            {
                metrics.RecordRoomTickPhaseDuration(PhaseNames[phase], _current[phase]);
            }
        }
    }

    /// <summary>
    /// Milliseconds between two raw timestamps. Unlike <c>GetElapsedTime</c>, which truncates to whole
    /// 100 ns TimeSpan ticks, this keeps the phases summing to the Tick total.
    /// </summary>
    private double MillisecondsBetween(long start, long end) =>
        (end - start) * 1000.0 / _time.TimestampFrequency;

    /// <summary>Mean, p95 and max of the whole Tick and of each phase over the Ticks in the ring.</summary>
    /// <returns>The summary (all zero before the first Tick ended).</returns>
    public RoomTickProfile Summarize()
    {
        var scratch = new double[_count];
        Array.Copy(_tickMs, scratch, _count);
        var tick = StatsOf(scratch);
        var phases = new RoomTickStats[PhaseCount];
        for (var phase = 0; phase < PhaseCount; phase++)
        {
            for (var index = 0; index < _count; index++)
            {
                scratch[index] = _phaseMs[(index * PhaseCount) + phase];
            }

            phases[phase] = StatsOf(scratch);
        }

        return new RoomTickProfile(_count, tick, phases);
    }

    /// <summary>Mean, nearest-rank p95 and max of <paramref name="values"/> (sorted in place).</summary>
    private static RoomTickStats StatsOf(double[] values)
    {
        if (values.Length == 0)
        {
            return default;
        }

        Array.Sort(values);
        var sum = 0.0;
        foreach (var value in values)
        {
            sum += value;
        }

        var rank = (int)Math.Ceiling(0.95 * values.Length) - 1;
        return new RoomTickStats(sum / values.Length, values[Math.Clamp(rank, 0, values.Length - 1)], values[^1]);
    }
}
