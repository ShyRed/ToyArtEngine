using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// One member's send budget (NET-19, ADR 0091): a token bucket of <c>Realtime:Bandwidth:BytesPerSecond</c>
/// with a one-second burst. Snapshots draw from it nearest Entity first; Chunk replies draw after them.
/// Sends that may not wait (spawns, despawns, owner changes) are charged even past zero, so the bucket
/// can run negative and later Ticks pay the debt. Owned by the Room's tick loop.
/// </summary>
internal sealed class SendBudget
{
    private long _lastRefillMs = long.MinValue;

    /// <summary>Bytes the member may still be sent (negative after a forced send).</summary>
    public double Tokens { get; private set; }

    /// <summary>What the Snapshot being built costs; charged by <see cref="CommitPlanned"/> once it was enqueued.</summary>
    public int Planned { get; set; }

    /// <summary>Updates the last Snapshot built had to defer (for <c>toyart.realtime.bandwidth.deferred</c>).</summary>
    public int Deferred { get; set; }

    /// <summary>Adds the tokens earned since the last refill, up to one second's worth (the first call fills the bucket).</summary>
    /// <param name="nowMs">The server time.</param>
    /// <param name="bytesPerSecond">The rate.</param>
    public void Refill(long nowMs, int bytesPerSecond)
    {
        if (_lastRefillMs == long.MinValue)
        {
            Tokens = bytesPerSecond;
        }
        else if (nowMs > _lastRefillMs)
        {
            Tokens = Math.Min(bytesPerSecond, Tokens + ((nowMs - _lastRefillMs) * (double)bytesPerSecond / 1000));
        }

        _lastRefillMs = Math.Max(_lastRefillMs, nowMs);
    }

    /// <summary>Charges <paramref name="bytes"/> (may go negative).</summary>
    /// <param name="bytes">The bytes sent.</param>
    public void Spend(int bytes) => Tokens -= bytes;

    /// <summary>Chunk reply bytes of this Tick, charged after the Snapshot (<see cref="CommitPlanned"/>).</summary>
    public int ReplyDebt { get; private set; }

    /// <summary>
    /// Chunk reply bytes of earlier Ticks the bucket could not pay yet. They are paid from the tokens a
    /// Snapshot leaves, never below zero, so Snapshots keep their refill while replies wait for it.
    /// </summary>
    public double ReplyOverdraft { get; private set; }

    /// <summary>What Chunk replies may still draw this Tick: the tokens less this Tick's replies and the unpaid ones.</summary>
    public double Available => Tokens - ReplyDebt - ReplyOverdraft;

    /// <summary>
    /// Whether the one <c>now</c> reply a Tick always gets may still go out (M13 §15): only while the
    /// unpaid replies stay below one second of the rate, so a client asking for <c>now</c> Chunks every
    /// Tick is held to the rate on average.
    /// </summary>
    /// <param name="bytesPerSecond">The rate.</param>
    /// <returns>True while the overdraft is below one burst.</returns>
    public bool MayForceReply(int bytesPerSecond) => ReplyOverdraft < bytesPerSecond;

    /// <summary>
    /// Records a Chunk reply (M13 §15). Replies draw from the bucket after Snapshots (ADR 0091): the
    /// Tick's Snapshot is planned against the tokens without them, and <see cref="CommitPlanned"/>
    /// charges them only down to zero; the rest is carried in <see cref="ReplyOverdraft"/> and paid
    /// by later Ticks before any further reply, so replies never starve Snapshots and never exceed the
    /// rate for long.
    /// </summary>
    /// <param name="bytes">The bytes sent.</param>
    public void SpendReply(int bytes) => ReplyDebt += bytes;

    /// <summary>Charges the planned cost of the Snapshot that was just enqueued, then pays replies from what is left.</summary>
    public void CommitPlanned()
    {
        Tokens -= Planned;
        Planned = 0;
        var owed = ReplyOverdraft + ReplyDebt;
        ReplyDebt = 0;
        if (owed <= 0)
        {
            return;
        }

        var paid = Math.Min(Math.Max(0, Tokens), owed);
        Tokens -= paid;
        ReplyOverdraft = owed - paid;
    }
}

/// <summary>
/// Upper estimates of the MessagePack size of Snapshot entries and Chunk replies (M13 §15): the
/// budget decides before encoding, so it never sends more than it charged.
/// </summary>
internal static class WireSize
{
    /// <summary>A Snapshot without entries: tick, time, flags, Player count, the array headers.</summary>
    public const int SnapshotOverhead = 40;

    /// <summary>A transform: Chunk Key, three mm values, the rotation, the array header.</summary>
    private const int Transform = 32;

    /// <summary>A velocity: three values and the header.</summary>
    private const int Velocity = 16;

    /// <summary>An entity spawn.</summary>
    /// <param name="spawn">The spawn.</param>
    /// <returns>Its size in bytes, at most.</returns>
    public static int Of(EntitySpawn spawn)
    {
        ArgumentNullException.ThrowIfNull(spawn);
        return 16 + Text(spawn.Prefab) + Text(spawn.Level) + Text(spawn.StableId) + Transform + Velocity + Blobs(spawn.Components);
    }

    /// <summary>An entity update.</summary>
    /// <param name="update">The update.</param>
    /// <returns>Its size in bytes, at most.</returns>
    public static int Of(EntityUpdate update)
    {
        ArgumentNullException.ThrowIfNull(update);
        return 16 + (update.Transform is null ? 0 : Transform) + (update.Velocity is null ? 0 : Velocity) + Text(update.Level ?? "")
            + Blobs(update.Components) + (update.RemovedComponents.Length * 5);
    }

    /// <summary>The Component name table entries.</summary>
    /// <param name="names">The entries.</param>
    /// <returns>Their size in bytes, at most.</returns>
    public static int Of(ComponentName[] names)
    {
        ArgumentNullException.ThrowIfNull(names);
        var size = 0;
        foreach (var name in names)
        {
            size += 8 + Text(name.Name);
        }

        return size;
    }

    /// <summary>A <c>CriticalData</c> message.</summary>
    /// <param name="data">The message.</param>
    /// <returns>Its size in bytes, at most.</returns>
    public static int Of(CriticalData data)
    {
        ArgumentNullException.ThrowIfNull(data);
        var size = 40 + Text(data.WorldId) + Text(data.Level) + Text(data.Recipe);
        foreach (var output in data.Outputs)
        {
            size += Of(output);
        }

        return size;
    }

    /// <summary>One critical output.</summary>
    /// <param name="output">The output.</param>
    /// <returns>Its size in bytes, at most.</returns>
    public static int Of(CriticalOutput output)
    {
        ArgumentNullException.ThrowIfNull(output);
        return 24 + Text(output.StepId) + Text(output.Generator) + output.Payload.Length + 5;
    }

    /// <summary>A <c>ChunkEdits</c> message.</summary>
    /// <param name="edits">The message.</param>
    /// <returns>Its size in bytes, at most.</returns>
    public static int Of(ChunkEdits edits)
    {
        ArgumentNullException.ThrowIfNull(edits);
        var size = 40 + Text(edits.WorldId);
        foreach (var op in edits.Ops)
        {
            size += 24 + Text(op.StableId) + Text(op.Prefab) + (op.Transform is null ? 0 : Transform) + Blobs(op.Components)
                + (op.Terrain is { } terrain ? 16 + (terrain.HeightIndices.Length * 10) + (terrain.MaterialIndices.Length * 5) + Text(terrain.Material) : 0)
                + (op.KitPiece is { } piece ? 48 + Text(piece.Kit) + Text(piece.Piece) : 0);
        }

        return size;
    }

    private static int Text(string text) => 5 + (text.Length * 3);

    private static int Blobs(ComponentBlob[] blobs)
    {
        var size = 5;
        foreach (var blob in blobs)
        {
            size += 10 + blob.Data.Length;
        }

        return size;
    }
}
