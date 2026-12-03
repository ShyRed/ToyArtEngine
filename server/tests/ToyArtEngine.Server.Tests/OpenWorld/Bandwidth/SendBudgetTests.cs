using ToyArtEngine.Server.Rooms;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Bandwidth;

/// <summary>M13 contract §15, ADR 0091: Chunk replies draw from the send budget after Snapshots.</summary>
public sealed class SendBudgetTests
{
    private const int BytesPerSecond = 16_384;

    [Fact]
    public void ChunkRepliesDoNotStarveTheNextSnapshots()
    {
        var budget = new SendBudget();
        budget.Refill(0, BytesPerSecond);

        // A Tick of the Chunk stream: one large reply (the one a now want always gets).
        budget.SpendReply(40_000);
        Assert.True(budget.Available < 0); // No further reply this Tick.
        Assert.Equal(BytesPerSecond, budget.Tokens); // The Tick's Snapshot is planned without it.

        budget.Planned = 1_000;
        budget.CommitPlanned();
        Assert.Equal(0, budget.Tokens); // The overdraft is not carried.
        Assert.Equal(0, budget.ReplyDebt);

        budget.Refill(50, BytesPerSecond);
        Assert.Equal(BytesPerSecond / 20.0, budget.Tokens, 6); // The next Snapshot has its refill.
    }

    [Fact]
    public void SmallRepliesAreChargedInFull()
    {
        var budget = new SendBudget();
        budget.Refill(0, BytesPerSecond);

        budget.SpendReply(2_000);
        budget.Planned = 1_000;
        budget.CommitPlanned();

        Assert.Equal(BytesPerSecond - 3_000, budget.Tokens);
    }
}
