using System.Security.Cryptography;
using System.Text.RegularExpressions;
using ToyArtEngine.Server.Hosting;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Accounts;

/// <summary>
/// The Account field rules of §9.1: ids, usernames, display names, roles and guest names. Every
/// rule a value breaks is one <see cref="ToyArtProblemItem"/> of TAE8605.
/// </summary>
internal static partial class AccountRules
{
    /// <summary>The role every Account has.</summary>
    public const string PlayerRole = "player";

    /// <summary>The global editor role.</summary>
    public const string EditorRole = "editor";

    /// <summary>The global admin role.</summary>
    public const string AdminRole = "admin";

    /// <summary>The longest display name in characters.</summary>
    public const int DisplayNameMaxLength = 32;

    /// <summary>The roles an admin may grant (player is implied).</summary>
    public static readonly IReadOnlySet<string> GrantableRoles = new HashSet<string>(StringComparer.Ordinal) { EditorRole, AdminRole };

    private const string GuestAlphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ23456789";

    /// <summary>A new Account id: UUIDv7, lower-case text.</summary>
    /// <returns>The id.</returns>
    public static string NewAccountId() => Guid.CreateVersion7().ToString("D");

    /// <summary>A guest display name, <c>Guest-</c> plus 4 characters of [A-Z2-9].</summary>
    /// <returns>The name.</returns>
    public static string NewGuestName() => "Guest-" + new string(RandomNumberGenerator.GetItems<char>(GuestAlphabet, 4));

    /// <summary>
    /// A generated username for an Account created by an external sign-in provider: the provider
    /// name (at most 20 characters), a dot and 8 random hex digits. It matches the username rule.
    /// </summary>
    /// <param name="provider">The provider name, ^[a-z][a-z0-9-]{0,31}$.</param>
    /// <returns>The username.</returns>
    public static string NewExternalUsername(string provider)
    {
        ArgumentException.ThrowIfNullOrEmpty(provider);
        var prefix = provider.Length > 20 ? provider[..20] : provider;
        return prefix + "." + Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(4));
    }

    /// <summary>The username as stored (lower-cased); null stays null.</summary>
    /// <param name="username">The username as sent.</param>
    /// <returns>The normalized username.</returns>
#pragma warning disable CA1308 // Usernames are stored in lower case by definition (§9.1).
    public static string? NormalizeUsername(string? username) => username?.ToLowerInvariant();
#pragma warning restore CA1308

    /// <summary>Adds the problem of a normalized username to <paramref name="problems"/>, if any.</summary>
    /// <param name="username">The lower-cased username.</param>
    /// <param name="problems">Collects the problem.</param>
    public static void CheckUsername(string? username, List<ToyArtProblemItem> problems)
    {
        ArgumentNullException.ThrowIfNull(problems);
        if (string.IsNullOrEmpty(username))
        {
            problems.Add(new("username", "is required"));
        }
        else if (!UsernamePattern().IsMatch(username))
        {
            problems.Add(new("username", "must match ^[a-z0-9][a-z0-9._-]{2,31}$"));
        }
    }

    /// <summary>The trimmed display name; adds its problem to <paramref name="problems"/> when it breaks the rule.</summary>
    /// <param name="displayName">The display name as sent.</param>
    /// <param name="problems">Collects the problem.</param>
    /// <returns>The trimmed name (empty when missing).</returns>
    public static string CheckDisplayName(string? displayName, List<ToyArtProblemItem> problems)
    {
        ArgumentNullException.ThrowIfNull(problems);
        var trimmed = (displayName ?? "").Trim();
        if (trimmed.Length == 0)
        {
            problems.Add(new("displayName", "is required"));
        }
        else if (trimmed.Length > DisplayNameMaxLength)
        {
            problems.Add(new("displayName", "must have at most 32 characters"));
        }
        else if (trimmed.Any(char.IsControl))
        {
            problems.Add(new("displayName", "must not contain control characters"));
        }

        return trimmed;
    }

    /// <summary>The roles an Account stores: player plus the granted roles, sorted.</summary>
    /// <param name="granted">Granted roles (editor, admin).</param>
    /// <returns>The sorted, distinct roles.</returns>
    public static IReadOnlyList<string> WithPlayer(IEnumerable<string> granted) =>
        granted.Append(PlayerRole).Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal).ToArray();

    /// <summary>The public view of a stored Account.</summary>
    /// <param name="account">The stored row.</param>
    /// <returns>The Account as Game code and HTTP answers see it.</returns>
    public static AccountInfo ToInfo(AccountRecord account)
    {
        ArgumentNullException.ThrowIfNull(account);
        return new AccountInfo(
            account.Id,
            account.DisplayName,
            account.Username,
            account.Username is null,
            account.Roles,
            account.CreatedAt,
            account.LastSeenAt);
    }

    /// <summary>The HTTP DTO of a stored Account.</summary>
    /// <param name="account">The stored row.</param>
    /// <returns>The DTO.</returns>
    public static AccountDto ToDto(AccountRecord account) => AccountDto.From(ToInfo(account));

    [GeneratedRegex("^[a-z0-9][a-z0-9._-]{2,31}$", RegexOptions.CultureInvariant)]
    private static partial Regex UsernamePattern();
}
