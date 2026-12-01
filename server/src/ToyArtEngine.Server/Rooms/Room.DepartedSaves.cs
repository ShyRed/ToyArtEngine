using ToyArtEngine.Server.Persistence;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The last Player save of every member that left the current Game World (M10 §10.5, review fix):
/// a join of the same Account loads its save from the database on the connection task, which can
/// run before the departure save is committed. A departed member's save that is unwritten, or was
/// written after that read began (<see cref="SaveClock"/>), is newer than what the join loaded, so
/// the joining member continues from it.
/// </summary>
internal sealed partial class Room
{
    private static long _saveClock;
    private readonly Dictionary<string, DepartedSave> _departedSaves = new(StringComparer.Ordinal);

    /// <summary>
    /// A process-wide clock bumped whenever a Room sees a departed member's save written. A join reads
    /// it before loading the save from the database; departed saves stamped later are newer.
    /// </summary>
    internal static long SaveClock => Interlocked.Read(ref _saveClock);

    /// <summary>Remembers a leaving member's final save; it counts as unwritten until every batch queued so far is committed.</summary>
    private void RememberDeparture(RoomMember member)
    {
        if (member.SaveLoadFailed || !member.SaveLoaded || BuildSave(member, force: true) is not { } final)
        {
            return;
        }

        var waitFor = _inFlight.Count == 0 ? 0 : _inFlight.Keys.Max();
        _departedSaves[member.Player.AccountId] = new DepartedSave(final.Save, waitFor, waitFor == 0 ? Interlocked.Increment(ref _saveClock) : long.MaxValue);
    }

    /// <summary>Stamps the departed saves whose batches are all committed (or given up on): they are in the database now.</summary>
    private void StampWrittenDepartures()
    {
        foreach (var (account, departed) in _departedSaves.ToList())
        {
            if (departed.Unwritten && !_inFlight.Keys.Any(id => id <= departed.WaitForBatchId))
            {
                _departedSaves[account] = departed with { Stamp = Interlocked.Increment(ref _saveClock) };
            }
        }
    }

    /// <summary>
    /// The state a joining member of <paramref name="accountId"/> continues from instead of the save
    /// its connection loaded (read at <paramref name="readClock"/>): a save that failed to write, or
    /// the departed save of this Game World when it is newer than that read; null otherwise.
    /// </summary>
    private CarriedState? CarriedSave(string accountId, long readClock)
    {
        if (_retrySaves.TryGetValue(accountId, out var unwritten) && unwritten.WorldId == WorldId)
        {
            _retrySaves.Remove(accountId);
            _departureBatches.Remove(accountId);
            return new CarriedState(unwritten, Unwritten: true);
        }

        if (_departedSaves.TryGetValue(accountId, out var departed) && departed.Save.WorldId == WorldId && departed.Stamp > readClock)
        {
            return new CarriedState(departed.Save, departed.Unwritten);
        }

        return null;
    }

    /// <summary>Forgets the departed saves of other Game Worlds (a Level change to another World).</summary>
    private void ForgetDepartures(string worldId)
    {
        foreach (var (account, departed) in _departedSaves.ToList())
        {
            if (departed.Save.WorldId != worldId)
            {
                _departedSaves.Remove(account);
            }
        }
    }

    /// <summary>A departed member's last save.</summary>
    /// <param name="Save">The save.</param>
    /// <param name="WaitForBatchId">The newest batch in flight when it departed (0 = none).</param>
    /// <param name="Stamp">The <see cref="SaveClock"/> when it was known written; <see cref="long.MaxValue"/> while unwritten.</param>
    private sealed record DepartedSave(PlayerSave Save, long WaitForBatchId, long Stamp)
    {
        /// <summary>True while a batch it may be in is not committed.</summary>
        public bool Unwritten => Stamp == long.MaxValue;
    }

    /// <summary>The state a joining member continues from.</summary>
    /// <param name="Save">The save.</param>
    /// <param name="Unwritten">True when it may not be in the database: the member's save is written again.</param>
    private sealed record CarriedState(PlayerSave Save, bool Unwritten);
}
