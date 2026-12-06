using System.Collections.Concurrent;
using ToyArtEngine.Server.Gameplay;
using ToyGame.Server.Generated;

namespace ToyGame.Server.Rules;

/// <summary>
/// Sends the Game event <c>LevelComplete</c> to every member when a Room starts its next Level: a
/// Player went through the portal at the end of a meadow (the client calls the built-in
/// <c>ChangeLevel</c>, see <c>client/src/room_portals.ts</c>). The first Level a Room opens on
/// completes nothing, so it sends no event.
/// </summary>
/// <remarks>
/// Room hooks are one object for every Room (a singleton), so the Level each Room played last is
/// kept per Room id, and forgotten when the last member leaves.
/// </remarks>
public sealed class LevelCompleteHooks : IRoomHooks
{
    private readonly ConcurrentDictionary<string, string> _lastLevel = new(StringComparer.Ordinal);

    /// <inheritdoc/>
    public ValueTask OnLevelStartedAsync(IGameRoom room)
    {
        ArgumentNullException.ThrowIfNull(room);
        if (_lastLevel.TryGetValue(room.Id, out var completed) && completed != room.Level)
        {
            room.SendEvent(GameProtocol.LevelComplete, new LevelCompleteEvent { Completed = completed, Next = room.Level });
        }

        _lastLevel[room.Id] = room.Level;
        return ValueTask.CompletedTask;
    }

    /// <inheritdoc/>
    public ValueTask OnPlayerLeftAsync(IGameRoom room, IRoomPlayer player)
    {
        ArgumentNullException.ThrowIfNull(room);
        ArgumentNullException.ThrowIfNull(player);
        if (room.Players.All(member => member.PlayerId == player.PlayerId))
        {
            _lastLevel.TryRemove(room.Id, out _);
        }

        return ValueTask.CompletedTask;
    }
}
