using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.Gameplay.Internal;

/// <summary>
/// The persistence side's answer to <c>SaveNow</c> (M10 §8.6, §10.5): queues a member's Player save and
/// the Game World's dirty state, and completes the ticket when the writer committed that batch. The
/// persistence stream registers an implementation; without one, <c>SaveNow</c> answers at once.
/// </summary>
internal interface IPlayerSaveRequests
{
    /// <summary>Queues the save of <paramref name="member"/> on the Room thread.</summary>
    /// <param name="room">The Room.</param>
    /// <param name="member">The member to save.</param>
    /// <param name="ticket">Completed (on any thread) when the writer committed, or failed (TAE8937).</param>
    /// <returns>False when nothing is saved for this Room (persistence off, or its Game World failed to load).</returns>
    bool TryQueue(Room room, RoomMember member, SaveNowTicket ticket);
}

/// <summary>One <c>SaveNow</c> waiting for the writer.</summary>
internal sealed class SaveNowTicket
{
    private readonly TaskCompletionSource<long> _committed = new(TaskCreationOptions.RunContinuationsAsynchronously);

    /// <summary>Completes with the commit time (Unix ms), or fails when the write failed.</summary>
    public Task<long> Committed => _committed.Task;

    /// <summary>The writer committed the save at <paramref name="savedAtMs"/>.</summary>
    /// <param name="savedAtMs">Server Unix ms of the commit.</param>
    public void Complete(long savedAtMs) => _committed.TrySetResult(savedAtMs);

    /// <summary>The write failed (TAE8937, after its retry).</summary>
    public void Fail() => _committed.TrySetException(new InvalidOperationException("The save was not written."));
}
