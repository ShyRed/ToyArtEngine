namespace ToyArtEngine.Server.Auth;

/// <summary>
/// The tag values of the Account and auth instruments of §6.4, recorded through
/// <see cref="Diagnostics.ToyArtMetrics"/>: <c>kind</c> of <c>toyart.accounts.created</c> and
/// <c>result</c> of <c>toyart.auth.signins</c> and <c>toyart.auth.refreshes</c>.
/// </summary>
internal static class AuthMetrics
{
    /// <summary><c>kind</c> of a new Guest Account.</summary>
    public const string Guest = "guest";

    /// <summary><c>kind</c> of a new registered Account.</summary>
    public const string Registered = "registered";

    /// <summary>Sign-in <c>result</c>: signed in.</summary>
    public const string Success = "success";

    /// <summary>Sign-in <c>result</c>: rejected credentials.</summary>
    public const string Failure = "failure";

    /// <summary>Sign-in <c>result</c>: the Account is locked.</summary>
    public const string Locked = "locked";

    /// <summary>Refresh <c>result</c>: a new token was issued.</summary>
    public const string Rotated = "rotated";

    /// <summary>Refresh <c>result</c>: unknown, expired or revoked token.</summary>
    public const string Rejected = "rejected";

    /// <summary>Refresh <c>result</c>: an already-used token; its Session was revoked.</summary>
    public const string Reused = "reused";
}
