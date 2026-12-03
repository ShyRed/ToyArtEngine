using ToyArtEngine.Server.Rooms;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Bandwidth;

/// <summary>
/// M13 contract §15, ADR 0091: the Snapshot send budget and the separate Chunk reply budget of
/// <c>OpenWorld:ChunkBytesPerSecond</c>, driven by a fake clock at 20 Hz.
/// </summary>
public sealed class SendBudgetTests
{
    private const int SnapshotBytesPerSecond = 16_384;
    private const int ChunkBytesPerSecond = 131_072;
    private const int ReplyBytes = 12_000;
    private const int RepliesPerTick = 4;
    private const int TickMs = 50;

    [Fact]
    public void SnapshotsAreChargedWhatWasPlanned()
    {
        var budget = new SendBudget();
        budget.Refill(0, SnapshotBytesPerSecond);

        budget.Planned = 1_000;
        budget.CommitPlanned();

        Assert.Equal(SnapshotBytesPerSecond - 1_000, budget.Tokens);
        Assert.Equal(0, budget.Planned);
    }

    [Fact]
    public void AFullReplyBucketAllowsABurstOfAboutOneSecond()
    {
        var budget = new ReplyBudget();
        budget.Refill(0, ChunkBytesPerSecond);
        var sent = 0;
        while (budget.MayReply)
        {
            budget.Spend(ReplyBytes);
            sent += ReplyBytes;
        }

        Assert.InRange(sent, ChunkBytesPerSecond, ChunkBytesPerSecond + ReplyBytes); // Negative by at most one reply.
        Assert.InRange(budget.Tokens, -ReplyBytes, 0);
    }

    [Fact]
    public void RepliesAreHeldToTheRateOnAverage()
    {
        const int Seconds = 10;
        var budget = new ReplyBudget();
        var sent = ServeTicks(budget, Seconds * 20, forceNow: false);

        // Rate times the time, plus the initial burst and one reply past zero.
        Assert.InRange(sent, ChunkBytesPerSecond * Seconds, (ChunkBytesPerSecond * (Seconds + 1)) + ReplyBytes);
    }

    [Fact]
    public void ForcedNowRepliesAreHeldToTheRateOnAverage()
    {
        const int Seconds = 10;
        var budget = new ReplyBudget();
        var sent = ServeTicks(budget, Seconds * 20, forceNow: true);

        // One forced reply per Tick would be 240 KB/s; the debt stops them at minus one second.
        Assert.InRange(sent, ChunkBytesPerSecond * Seconds, (ChunkBytesPerSecond * (Seconds + 2)) + ReplyBytes);
        Assert.True(budget.Tokens > -(ChunkBytesPerSecond + ReplyBytes)); // In debt by at most one second and one reply.
    }

    [Fact]
    public void ForcedRepliesStopOnceTheDebtReachesOneSecond()
    {
        var budget = new ReplyBudget();
        budget.Refill(0, ChunkBytesPerSecond);
        budget.Spend(2 * ChunkBytesPerSecond);

        Assert.False(budget.MayReply);
        Assert.False(budget.MayForceReply(ChunkBytesPerSecond));

        budget.Refill(TickMs, ChunkBytesPerSecond);
        Assert.True(budget.MayForceReply(ChunkBytesPerSecond));
    }

    /// <summary>Mirrors <c>Room.ServeChunkQueues</c>: up to four replies a Tick while tokens are left, the first one forced when asked.</summary>
    private static long ServeTicks(ReplyBudget budget, int ticks, bool forceNow)
    {
        long sent = 0;
        for (var tick = 0; tick < ticks; tick++)
        {
            budget.Refill(tick * TickMs, ChunkBytesPerSecond);
            for (var replies = 0; replies < RepliesPerTick; replies++)
            {
                var starved = forceNow && replies == 0 && budget.MayForceReply(ChunkBytesPerSecond);
                if (!budget.MayReply && !starved)
                {
                    break;
                }

                budget.Spend(ReplyBytes);
                sent += ReplyBytes;
            }
        }

        return sent;
    }
}
