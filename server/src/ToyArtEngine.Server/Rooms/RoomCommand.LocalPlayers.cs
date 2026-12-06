namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// A reserved guest seat becomes a member (M20 §11.3): Player Character record, spawn and
/// <c>LocalPlayerAdded</c>. Removing a guest seat posts a silent <see cref="LeaveCommand"/>.
/// </summary>
/// <param name="Player">The guest seat.</param>
/// <param name="Client">The primary Player's connection.</param>
/// <param name="RequestId">The <c>AddLocalPlayer</c> request to answer.</param>
/// <param name="Components">Replicated Component names the client declared for this Character.</param>
internal sealed record AddLocalPlayerCommand(Player Player, IRoomClient Client, uint RequestId, string[] Components) : PlayerCommand(Player);
