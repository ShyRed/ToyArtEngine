namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// One member's Chunk reply budget (M13 §15, ADR 0091): its own token bucket of
/// <c>ToyArt:OpenWorld:ChunkBytesPerSecond</c> with a one-second burst, apart from the Snapshot
/// <see cref="SendBudget"/>, so terrain streaming never takes Snapshot bytes and Snapshots never hold
/// back Chunk replies. A reply goes out while tokens are left and is charged in full, so the bucket
/// runs negative by at most one reply; later refills pay that debt before the next reply.
/// </summary>
internal sealed class ReplyBudget : TokenBucket
{
    /// <summary>Whether a further reply may go out this Tick: tokens are left.</summary>
    public bool MayReply => Tokens > 0;

    /// <summary>
    /// Whether the one <c>now</c> reply a Tick always gets may still go out although
    /// <see cref="MayReply"/> is false (M13 §15): only while the debt stays below one second of the
    /// rate, so a client asking for <c>now</c> Chunks every Tick is held to the rate on average.
    /// </summary>
    /// <param name="bytesPerSecond">The rate.</param>
    /// <returns>True while the bucket is above minus one burst.</returns>
    public bool MayForceReply(int bytesPerSecond) => Tokens > -bytesPerSecond;
}
