using System.Globalization;

namespace ToyArtEngine.Server.Diagnostics;

/// <summary>
/// Local Player errors (M20 contract §14): guest seats that a Room refuses, and malformed
/// <c>AddLocalPlayer</c> requests that close the connection.
/// </summary>
internal static partial class ServerErrors
{
    /// <summary>TAE8964: an <c>AddLocalPlayer</c> in a Room without a free seat.</summary>
    /// <param name="slot">The Local Player slot.</param>
    /// <param name="maxPlayers">The Room's seats.</param>
    /// <returns>The error.</returns>
    public static ToyArtException LocalPlayerRoomFull(int slot, int maxPlayers) => new(
        ToyArtErrorCodes.LocalPlayerRoomFull,
        "Room full for a Local Player",
        string.Create(CultureInfo.InvariantCulture, $"Local Player slot {slot} cannot join: the Room already seats {maxPlayers} Players."),
        "Guest seats count against MaxPlayersPerRoom and MaxPlayersPerWorld like any Player (ADR 0102).",
        "Play with fewer Local Players in this Room, or raise ToyArt:MaxPlayersPerRoom.");

    /// <summary>TAE8965: a malformed Local Player request.</summary>
    /// <param name="problem">What is wrong (a slot already seated, a fifth Player).</param>
    /// <returns>The error.</returns>
    public static ToyArtException LocalPlayerMalformed(string problem) => new(
        ToyArtErrorCodes.LocalPlayerMalformed,
        "Malformed Local Player request",
        $"A Local Player request was rejected: {problem}.",
        "One connection carries at most 4 Players, one per slot; a client that breaks this is closed like for any malformed message.",
        "Send AddLocalPlayer once per joined slot 1–3 and RemoveLocalPlayer when the slot leaves (the engine's game.room does this).");
}
