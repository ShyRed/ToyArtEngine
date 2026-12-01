using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Random identifiers of the realtime layer and the Level key rule: Room ids ("r" + 12 base32
/// characters), connection ids ("c" + 12), Join Codes (4 characters of an alphabet without 0/O and
/// 1/I, 32^4 ≈ 1 M codes, TUNED) and the Level key pattern the server checks (§5 notes).
/// </summary>
internal static partial class RoomIds
{
    /// <summary>The Join Code alphabet: upper-case letters and digits without the look-alikes 0, 1, I and O.</summary>
    public const string JoinCodeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    /// <summary>The length of a Join Code.</summary>
    public const int JoinCodeLength = 4;

    private const string Base32Alphabet = "abcdefghijklmnopqrstuvwxyz234567";

    /// <summary>A new Room id.</summary>
    /// <returns>"r" + 12 random base32 characters.</returns>
    public static string NewRoomId() => "r" + RandomString(Base32Alphabet, 12);

    /// <summary>A new connection id.</summary>
    /// <returns>"c" + 12 random base32 characters.</returns>
    public static string NewConnectionId() => "c" + RandomString(Base32Alphabet, 12);

    /// <summary>A new random Join Code (uniqueness is the Room manager's job).</summary>
    /// <returns>4 characters of <see cref="JoinCodeAlphabet"/>.</returns>
    public static string NewJoinCode() => RandomString(JoinCodeAlphabet, JoinCodeLength);

    /// <summary>The canonical (upper-case) form of a Join Code typed in any case.</summary>
    /// <param name="joinCode">The code as sent.</param>
    /// <returns>The upper-case code.</returns>
    public static string NormalizeJoinCode(string joinCode)
    {
        ArgumentNullException.ThrowIfNull(joinCode);
        return joinCode.Trim().ToUpperInvariant();
    }

    /// <summary>True when <paramref name="level"/> matches <c>^[a-z0-9][a-z0-9._/-]{0,127}$</c>.</summary>
    /// <param name="level">A Level key from a client.</param>
    /// <returns>Whether the server accepts it.</returns>
    public static bool IsLevelKey(string? level) => level is not null && LevelPattern().IsMatch(level);

    private static string RandomString(string alphabet, int length) =>
        RandomNumberGenerator.GetString(alphabet, length);

    [GeneratedRegex("^[a-z0-9][a-z0-9._/-]{0,127}$", RegexOptions.CultureInvariant)]
    private static partial Regex LevelPattern();
}
