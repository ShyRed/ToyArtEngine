using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal;
using ToyArtEngine.Server.Persistence;
using GameError = ToyArtEngine.Server.Gameplay.GameError;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Where gameplay (M10 §8, §9) meets authority and persistence inside a Room: Game events, Level
/// changes and ownership moves asked for by Rule Handlers, <c>SaveNow</c>, the inventory a Player save
/// carries, and the gameplay side of a Level change (the new Game World's save, <c>LevelStart</c>).
/// Room thread only.
/// </summary>
internal sealed partial class Room
{
    /// <summary>Sends a Game event to one member, or to every connected member when <paramref name="playerId"/> is null.</summary>
    /// <param name="tag">The event tag.</param>
    /// <param name="payload">The encoded payload.</param>
    /// <param name="playerId">The receiving Player, or null.</param>
    internal void SendGameEvent(int tag, byte[] payload, int? playerId)
    {
        var message = new GameEvent { ServerTick = ServerTick, EventTag = tag, Payload = payload };
        if (ProtocolValidation.Validate(message) is { } problem)
        {
            throw new ArgumentException($"The Game event with tag {tag} breaks the wire limits: {problem}", nameof(payload));
        }

        foreach (var member in _members.Values)
        {
            if (playerId is null || member.Player.PlayerId == playerId)
            {
                member.Client?.Send(message);
            }
        }
    }

    /// <summary>
    /// Starts a Level change (§11.1) through the Level flow; null when it started (and
    /// <paramref name="loaded"/> completes when the Room switched to the new Level), else the TAE8932
    /// refusal whose <c>reason</c> parameter says why (<see cref="TryChangeLevel"/>).
    /// </summary>
    /// <param name="requesterPlayerId">The asking Player (built-in <c>ChangeLevel</c>), or 0 for a Rule Handler.</param>
    /// <param name="level">The new Level key.</param>
    /// <param name="reason">Why the Level changes.</param>
    /// <param name="loaded">Completes when the new Level is loaded on the server.</param>
    /// <returns>Null when started, else the refusal.</returns>
    internal GameError? TryStartLevelChange(int requesterPlayerId, string level, LevelChangeReason reason, out Task loaded)
    {
        var completion = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var refused = TryChangeLevel(requesterPlayerId, level, reason, completion);
        loaded = refused is null ? completion.Task : Task.CompletedTask;
        return refused;
    }

    /// <summary>Queues a <c>SaveNow</c> of a member through the persistence side; null when nothing is saved for this Room.</summary>
    /// <param name="playerId">The Player.</param>
    /// <returns>The ticket completed at the commit, or null.</returns>
    internal SaveNowTicket? QueueSaveNow(int playerId)
    {
        if (!_members.TryGetValue(playerId, out var member))
        {
            return null;
        }

        if (member.IsGuestSeat)
        {
            // A guest seat keeps no Player Save (ADR 0102): SaveNow succeeds and writes nothing.
            var nothing = new SaveNowTicket();
            nothing.Complete(GameplayTimeMs);
            return nothing;
        }

        var requests = Services.Provider.GetService<IPlayerSaveRequests>() ?? RoomSaveRequests.Instance;
        var ticket = new SaveNowTicket();
        return requests.TryQueue(this, member, ticket) ? ticket : null;
    }

    /// <summary>Moves ownership as a Rule Handler decides (§8.2 <c>SetOwner</c>): the ownership side's rules, messages and held state.</summary>
    /// <param name="netId">The Entity.</param>
    /// <param name="ownerPlayerId">The new Owner (0 = the server).</param>
    internal void SetOwnerByRule(uint netId, int ownerPlayerId) => SetOwnerByRule(netId, ownerPlayerId, GameplayTimeMs);

    /// <summary>The inventory a member's Player save carries: its live gameplay inventory.</summary>
    partial void ReadSaveInventory(RoomMember member, ref IReadOnlyList<InventorySlotState>? slots, ref uint revision)
    {
        if (GameplayOf(member.Player.PlayerId) is { } player)
        {
            slots = player.Inventory.CopySlots();
            revision = player.Inventory.Revision;
        }
    }

    /// <summary>
    /// A Player save of the new Game World arrived during a Level change: the member's inventory becomes
    /// the one saved in that World (empty when it has none). Runs before the persistence side records
    /// the save, so the restored inventory is the saved state, not a change.
    /// </summary>
    private void ApplyPlayerSaveLoadedGameplay(PlayerSaveLoadedCommand command)
    {
        if (!_members.TryGetValue(command.Player.PlayerId, out var member) || member.SaveLoaded || command.WorldId != WorldId
            || GameplayOf(member.Player.PlayerId) is not { } player)
        {
            return;
        }

        player.Inventory.Restore(command.Save?.Inventory ?? []);
    }

    /// <summary>A member started on the new Level: its whole inventory follows <c>LevelStart</c>, and the Room hooks hear the Level start once.</summary>
    partial void OnMemberLevelStartedGameplay(RoomMember member, long nowMs)
    {
        GameplayTimeMs = nowMs;
        SendInventory(GameplayFor(member));
        SendKitState(member); // The new Game World's Flags and transformations (M16 §18.2).
        NotifyLevelStarted();
    }

    /// <summary>The default <c>SaveNow</c> path: the Room's own persistence (§10.5), answered once the writer committed.</summary>
    private sealed class RoomSaveRequests : IPlayerSaveRequests
    {
        /// <summary>The one instance.</summary>
        public static RoomSaveRequests Instance { get; } = new();

        /// <inheritdoc/>
        public bool TryQueue(Room room, RoomMember member, SaveNowTicket ticket)
        {
            if (!room.PersistenceWritable)
            {
                return false;
            }

            var savedAt = room.SaveNowAsync(member);
            var time = room.Services.Provider.GetService<TimeProvider>() ?? TimeProvider.System;
            _ = savedAt.ContinueWith(
                done =>
                {
                    if (done.IsCompletedSuccessfully && done.Result)
                    {
                        ticket.Complete(time.GetUtcNow().ToUnixTimeMilliseconds());
                    }
                    else
                    {
                        ticket.Fail();
                    }
                },
                CancellationToken.None,
                TaskContinuationOptions.ExecuteSynchronously,
                TaskScheduler.Default);
            return true;
        }
    }
}
