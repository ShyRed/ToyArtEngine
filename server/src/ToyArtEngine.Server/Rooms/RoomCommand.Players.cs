using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Persistence;

namespace ToyArtEngine.Server.Rooms;

/// <summary>A Game Action request (M10 §8.1), already decoded and limit-checked by the connection.</summary>
/// <param name="Player">The calling Player.</param>
/// <param name="Client">The calling connection (the result goes back on it).</param>
/// <param name="Message">The message: request id, action tag and payload bytes.</param>
internal sealed record GameActionCommand(Player Player, IRoomClient Client, GameAction Message) : PlayerCommand(Player);

/// <summary>An Entity message to route to the Entity's Owner (M10 §6.5).</summary>
/// <param name="Player">The sending Player.</param>
/// <param name="Client">The sending connection.</param>
/// <param name="Message">The message: Net Id, tag and payload bytes.</param>
internal sealed record EntityMessageCommand(Player Player, IRoomClient Client, EntityMessage Message) : PlayerCommand(Player);

/// <summary>A <c>RequestOwnership</c> or <c>ReleaseOwnership</c> (M10 §6.2).</summary>
/// <param name="Player">The asking Player.</param>
/// <param name="Client">The asking connection (the answer goes back on it).</param>
/// <param name="RequestId">The request to answer.</param>
/// <param name="NetId">The Entity.</param>
/// <param name="Release">True for a release, false for a request.</param>
internal sealed record OwnershipCommand(Player Player, IRoomClient Client, uint RequestId, uint NetId, bool Release) : PlayerCommand(Player);

/// <summary>A member loaded the Level of a Level change (M10 §11.1 step 4).</summary>
/// <param name="Player">The Player.</param>
/// <param name="Client">Its connection.</param>
/// <param name="ChangeId">The Level change it answers (a stale one is ignored).</param>
/// <param name="Level">The Level it loaded.</param>
internal sealed record LevelReadyCommand(Player Player, IRoomClient Client, uint ChangeId, string Level) : PlayerCommand(Player);

/// <summary>A Ping's RTT report (M10 §6.3): sets the member's RTT for delegated simulation.</summary>
/// <param name="Player">The Player.</param>
/// <param name="RttMs">The client's RTT estimate in ms (0 = unknown).</param>
internal sealed record PingCommand(Player Player, int RttMs) : PlayerCommand(Player);

/// <summary>A Player save the Room asked for finished loading (Level change, M10 §10.3).</summary>
/// <param name="Player">The Player.</param>
/// <param name="WorldId">The Game World the save belongs to.</param>
/// <param name="Save">The save, or null when there is none.</param>
/// <param name="Failed">True when the load failed (TAE8938; the Player continues without a save).</param>
internal sealed record PlayerSaveLoadedCommand(Player Player, string WorldId, PlayerSave? Save, bool Failed) : PlayerCommand(Player);
