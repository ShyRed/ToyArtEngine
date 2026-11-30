using System.Globalization;

namespace ToyArtEngine.Server.Diagnostics;

/// <summary>Auth and Account errors (TAE86xx, M06 contract §9 and §15).</summary>
internal static partial class ServerErrors
{
    /// <summary>TAE8601: wrong username or password (the same answer for both, §9.3).</summary>
    public static ToyArtException InvalidCredentials() => new(
        ToyArtErrorCodes.InvalidCredentials,
        "Invalid credentials",
        "The username or password is wrong.",
        "The server does not say which one, so usernames cannot be probed.",
        "Check both and try again; repeated failures lock the Account for a while.");

    /// <summary>TAE8602: the Account is locked after failed sign-ins.</summary>
    public static ToyArtException AccountLocked(int retryAfterSeconds) => new(
        ToyArtErrorCodes.AccountLocked,
        "Account locked",
        string.Create(CultureInfo.InvariantCulture, $"Too many failed sign-ins; the Account is locked for {retryAfterSeconds} more seconds."),
        "Lockouts with growing backoff stop password guessing.",
        "Wait for the Retry-After seconds, then sign in with the right password.");

    /// <summary>TAE8603: the password breaks the policy (problems listed separately).</summary>
    public static ToyArtException WeakPassword() => new(
        ToyArtErrorCodes.WeakPassword,
        "Weak password",
        "The password does not meet the password policy.",
        "Passwords must be long enough, differ from the username and not be known from a breach.",
        "Choose a password that fixes every listed problem.");

    /// <summary>TAE8604: the username is taken.</summary>
    public static ToyArtException UsernameTaken(string username) => new(
        ToyArtErrorCodes.UsernameTaken,
        "Username taken",
        $"Another Account has the username \"{username}\".",
        "Usernames are unique per server.",
        "Choose another username.");

    /// <summary>TAE8605: username or display name breaks its rule (problems listed separately).</summary>
    public static ToyArtException InvalidAccountField() => new(
        ToyArtErrorCodes.InvalidAccountField,
        "Invalid Account field",
        "The username or display name breaks its rule.",
        "Usernames match ^[a-z0-9][a-z0-9._-]{2,31}$; display names have 1 to 32 characters and no control characters.",
        "Fix every listed field.");

    /// <summary>TAE8606: no valid access token.</summary>
    public static ToyArtException NotAuthenticated() => new(
        ToyArtErrorCodes.NotAuthenticated,
        "Not authenticated",
        "The request has no valid access token (missing, invalid, expired or revoked).",
        "This endpoint needs a signed-in Account.",
        "Refresh the session or sign in; @toyart/net does this automatically.");

    /// <summary>TAE8607: the Account lacks a role or Project permission.</summary>
    public static ToyArtException Forbidden(string permission) => new(
        ToyArtErrorCodes.Forbidden,
        "Forbidden",
        $"The Account lacks the \"{permission}\" permission.",
        "Roles and Project membership decide who may read and write.",
        "Ask an admin to grant the role or the Project membership.");

    /// <summary>TAE8608: the refresh token was rejected.</summary>
    public static ToyArtException RefreshRejected() => new(
        ToyArtErrorCodes.RefreshRejected,
        "Refresh rejected",
        "The refresh token is unknown, expired, revoked or was already used.",
        "Refresh tokens rotate on every use; presenting a used one revokes its whole Session.",
        "Sign in again.");

    /// <summary>TAE8609: upgrade of an Account that is not a guest.</summary>
    public static ToyArtException NotAGuest() => new(
        ToyArtErrorCodes.NotAGuest,
        "Not a guest",
        "The signed-in Account already has a username.",
        "Only Guest Accounts can be upgraded to registered Accounts.",
        "Sign in with the username and password instead.");

    /// <summary>TAE8610: the settings body is not a valid settings document.</summary>
    public static ToyArtException InvalidAccountSettings(string reason) => new(
        ToyArtErrorCodes.InvalidAccountSettings,
        "Invalid Account settings",
        $"The settings document was rejected: {reason}.",
        "The server stores only a JSON object with type \"settings\", an integer formatVersion and at most 16 KiB.",
        "Send the canonical text of the settings document (@toyart/engine does this).");

    /// <summary>TAE8611: no sign-in provider of that name.</summary>
    public static ToyArtException UnknownAuthProvider(string provider, IEnumerable<string> registered) => new(
        ToyArtErrorCodes.UnknownAuthProvider,
        "Unknown auth provider",
        $"No sign-in provider is named \"{provider}\".",
        $"Registered providers: {string.Join(", ", registered)}.",
        "Use one of the registered names or register the provider with AddAuthProvider<T>().");

    /// <summary>TAE8612: no Account with that id.</summary>
    public static ToyArtException AccountNotFound(string accountId) => new(
        ToyArtErrorCodes.AccountNotFound,
        "Account not found",
        $"No Account has the id \"{accountId}\".",
        "Account ids are UUIDv7 values issued by this server.",
        "Check the id.");

    /// <summary>TAE8613: refresh or logout without the CSRF header.</summary>
    public static ToyArtException MissingCsrfHeader() => new(
        ToyArtErrorCodes.MissingCsrfHeader,
        "Missing CSRF header",
        "The request has no \"X-ToyArt-Csrf: 1\" header.",
        "Refresh and logout use the cookie; the header proves the request comes from the Game's own page.",
        "Use @toyart/net, or send the header yourself.");
}
