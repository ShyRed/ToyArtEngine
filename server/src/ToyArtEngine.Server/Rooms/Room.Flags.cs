using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal;
using ToyArtEngine.Server.Gameplay.Internal.Kit;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Flags in a Room (M16 contract §18.2, §18.4, ADR 0104): the Game World's Flags, loaded with it and
/// written with its flush, and <c>FlagsChanged</c>: both scopes in full to a member on join, resume
/// and Level start, then the changed names at the end of every Tick in which Flags changed (world
/// scope to every member, player scope to that Player). Room thread only.
/// </summary>
internal sealed partial class Room
{
    private WorldFlagStore? _worldFlags;
    private bool _worldFlagsReplaced;

    /// <summary>The Game World's Flags (<c>IGameRoom.Flags</c>).</summary>
    internal WorldFlagStore WorldFlags => _worldFlags ??= new WorldFlagStore(SyncContext.CheckOnRoomThread);

    /// <summary>
    /// The Game World changed (<see cref="AttachGameWorld"/>): the stored Flags of the new one replace
    /// the old ones, and every member gets them in full at the end of the Tick. The same Game World
    /// again (a reload of its Level, or no persistence at all) keeps the Flags in memory.
    /// </summary>
    /// <param name="worldId">The Game World id ("" without persistence).</param>
    /// <param name="stored">The stored Flags, or null.</param>
    private void AttachWorldFlags(string worldId, IReadOnlyDictionary<string, int>? stored)
    {
        if (_worldFlags is not null && WorldFlags.WorldId == worldId)
        {
            return;
        }

        WorldFlags.Load(worldId, stored);
        _worldFlagsReplaced = true;
    }

    /// <summary>
    /// The player-scope Flags of a member (<c>IRoomPlayer.Flags</c>): its own, or for a guest seat its
    /// primary Player's. <c>FlagsChanged</c> carries no Local Player slot and the client keeps one
    /// player scope per connection, so every Local Player of a device reads and writes that one scope;
    /// separate guest Flags would never reach the client and would disagree with what it shows.
    /// </summary>
    /// <param name="player">The member's gameplay state.</param>
    /// <returns>The Flags.</returns>
    internal PlayerFlagStore PlayerFlagsOf(PlayerGameplay player) =>
        player.Member.PrimaryMember is { } primary && GameplayOf(primary.Player.PlayerId) is { } owner ? owner.Flags : player.Flags;

    /// <summary>Sends both Flag scopes in full to <paramref name="member"/>.</summary>
    /// <param name="member">The member.</param>
    private void SendFullFlags(RoomMember member)
    {
        SendFlags(FlagScope.World, full: true, WorldFlags.Snapshot(), member.Player.PlayerId);
        SendFullPlayerFlags(member);
    }

    /// <summary>Sends the member's own Flags in full (its Player Save arrived, or it joined).</summary>
    /// <param name="member">The member.</param>
    private void SendFullPlayerFlags(RoomMember member)
    {
        if (GameplayOf(member.Player.PlayerId) is { } player)
        {
            player.Flags.ClearChanged();
            SendFlags(FlagScope.Player, full: true, player.Flags.Snapshot(), member.Player.PlayerId);
        }
    }

    /// <summary>The end of a Tick: the changed Flags of each scope go out (§18.2).</summary>
    private void SyncFlags()
    {
        if (_worldFlags is not null)
        {
            if (_worldFlagsReplaced)
            {
                _worldFlagsReplaced = false;
                WorldFlags.ClearChanged();
                SendFlags(FlagScope.World, full: true, WorldFlags.Snapshot(), playerId: null);
            }
            else if (WorldFlags.TakeChanged() is { Count: > 0 } changed)
            {
                SendFlags(FlagScope.World, full: false, Pick(WorldFlags, changed), playerId: null);
            }
        }

        foreach (var player in _gameplayPlayers.Values)
        {
            if (player.Flags.TakeChanged() is { Count: > 0 } changed)
            {
                SendFlags(FlagScope.Player, full: false, Pick(player.Flags, changed), player.Member.Player.PlayerId);
            }
        }
    }

    private static SortedDictionary<string, int> Pick(FlagStore flags, IReadOnlyList<string> names)
    {
        var all = flags.Snapshot();
        var picked = new SortedDictionary<string, int>(StringComparer.Ordinal);
        foreach (var name in names)
        {
            picked[name] = all.GetValueOrDefault(name);
        }

        return picked;
    }

    private void SendFlags(FlagScope scope, bool full, IReadOnlyDictionary<string, int> values, int? playerId)
    {
        var flags = values.OrderBy(entry => entry.Key, StringComparer.Ordinal).Select(entry => new FlagValue { Name = entry.Key, Value = entry.Value }).ToArray();
        var payload = EngineActions.FlagsChanged.Payload.Encode(new FlagsChangedEvent { Scope = scope, Full = full, Flags = flags });
        SendGameEvent(EngineActions.FlagsChanged.Tag, payload, playerId);
    }
}
