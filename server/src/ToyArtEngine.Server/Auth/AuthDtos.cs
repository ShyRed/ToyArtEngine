using ToyArtEngine.Server.Accounts;

namespace ToyArtEngine.Server.Auth;

/// <summary>Answer of every sign-in route (§9.7); the refresh token travels only in the cookie.</summary>
/// <param name="AccessToken">The <c>tae1</c> access token.</param>
/// <param name="ExpiresIn">Seconds until the access token expires.</param>
/// <param name="Account">The signed-in Account.</param>
internal sealed record SessionResponse(string AccessToken, int ExpiresIn, AccountDto Account);

/// <summary>Body of <c>POST /api/auth/guest</c>.</summary>
/// <param name="DisplayName">Optional display name; default <c>Guest-XXXX</c>.</param>
/// <param name="Persistent">
/// False: the answer carries an Access Token but no refresh cookie, so the Session cannot be
/// refreshed (tab-scoped guests, M09 §12); null or true: a normal Session.
/// </param>
internal sealed record GuestRequest(string? DisplayName = null, bool? Persistent = null);

/// <summary>Body of <c>POST /api/auth/register</c> and <c>POST /api/auth/upgrade</c>.</summary>
/// <param name="Username">The username (lower-cased on input).</param>
/// <param name="Password">The password (never logged, S2).</param>
/// <param name="DisplayName">Optional display name; default the username.</param>
internal sealed record RegisterRequest(string? Username, string? Password, string? DisplayName = null);

/// <summary>Body of <c>POST /api/auth/login</c> for the built-in "password" provider.</summary>
/// <param name="Provider">The sign-in provider; default "password".</param>
/// <param name="Username">The username.</param>
/// <param name="Password">The password (never logged, S2).</param>
internal sealed record PasswordLoginRequest(string? Provider, string? Username, string? Password);
