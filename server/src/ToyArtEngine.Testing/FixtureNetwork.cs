namespace ToyArtEngine.Testing;

/// <summary>
/// Seeded conditions on one <see cref="FixturePlayer"/>'s link, applied both ways (M24 contract
/// §6.3, QA-25): a message is delivered at <c>now + latency + jitter·r</c>, plus
/// <see cref="LossRetransmitMs"/> when it is lost, and never before an earlier one, as on a
/// WebSocket (a lost message stalls every later one; nothing is dropped or reordered). The same
/// model as the TS network simulator.
/// </summary>
/// <param name="LatencyMs">One way, ms.</param>
/// <param name="JitterMs">Uniform 0..jitter extra per message, ms.</param>
/// <param name="LossPercent">Percent of messages that stall for one retransmit.</param>
/// <param name="Seed">The seed of the random draws (default 0x7e7, the TS <c>SIMULATION_SEED</c>).</param>
public sealed record NetworkConditions(int LatencyMs = 0, int JitterMs = 0, double LossPercent = 0, int Seed = 0x7e7)
{
    /// <summary>The extra delay of a lost message (one retransmission), ms.</summary>
    public const int LossRetransmitMs = 200;

    /// <summary>True when any condition delays a message.</summary>
    public bool Delays => LatencyMs > 0 || JitterMs > 0 || LossPercent > 0;
}

/// <summary>
/// The delay lines of one fake connection, one per direction, on the fixture clock (<c>NowMs</c>).
/// Without conditions every message is due at once.
/// </summary>
internal sealed class FixtureNetwork
{
    private readonly NetworkConditions? _conditions;
    private readonly Random? _random;
    private double _lastOutDue = double.NegativeInfinity;
    private double _lastInDue = double.NegativeInfinity;

    /// <summary>Creates the delay lines of <paramref name="conditions"/> (null: none).</summary>
    /// <param name="conditions">The conditions, or null.</param>
    public FixtureNetwork(NetworkConditions? conditions)
    {
        if (conditions is not null)
        {
            ArgumentOutOfRangeException.ThrowIfNegative(conditions.LatencyMs);
            ArgumentOutOfRangeException.ThrowIfNegative(conditions.JitterMs);
            ArgumentOutOfRangeException.ThrowIfNegative(conditions.LossPercent);
            ArgumentOutOfRangeException.ThrowIfGreaterThan(conditions.LossPercent, 100);
        }

        _conditions = conditions is { Delays: true } ? conditions : null;
        _random = _conditions is null ? null : new Random(_conditions.Seed);
    }

    /// <summary>When a message the Room sends at <paramref name="nowMs"/> reaches the client.</summary>
    /// <param name="nowMs">The fixture clock.</param>
    /// <returns>The due time, ms.</returns>
    public double OutboundDue(long nowMs) => Next(nowMs, ref _lastOutDue);

    /// <summary>When a message the client sends at <paramref name="nowMs"/> reaches the Room.</summary>
    /// <param name="nowMs">The fixture clock.</param>
    /// <returns>The due time, ms.</returns>
    public double InboundDue(long nowMs) => Next(nowMs, ref _lastInDue);

    private double Next(long nowMs, ref double lastDue)
    {
        double due = nowMs;
        if (_conditions is { } conditions && _random is { } random)
        {
            due += conditions.LatencyMs;
            if (conditions.JitterMs > 0)
            {
                due += random.NextDouble() * conditions.JitterMs;
            }

            if (conditions.LossPercent > 0 && random.NextDouble() * 100 < conditions.LossPercent)
            {
                due += NetworkConditions.LossRetransmitMs;
            }
        }

        lastDue = Math.Max(lastDue, due);
        return lastDue;
    }
}
