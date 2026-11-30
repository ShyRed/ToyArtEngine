using ToyArtEngine.Server.Accounts;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.Auth;

/// <summary>
/// The checked body of <c>register</c> and <c>upgrade</c>: either the normalized credentials or the
/// error to answer (422 TAE8605 for username and display name, then 422 TAE8603 for the password).
/// </summary>
/// <param name="Username">The lower-cased username.</param>
/// <param name="Password">The password.</param>
/// <param name="DisplayName">The trimmed display name (default: the username).</param>
/// <param name="Error">The error to answer, or null when the body is acceptable.</param>
/// <param name="Problems">The problems of <paramref name="Error"/>.</param>
internal sealed record RegistrationCheck(
    string Username, string Password, string DisplayName, ToyArtException? Error, IReadOnlyList<ToyArtProblemItem> Problems)
{
    /// <summary>Checks a registration body against the Account rules and the password policy.</summary>
    /// <param name="body">The body, or null when it was missing or malformed.</param>
    /// <param name="policy">The password policy.</param>
    /// <param name="cancellationToken">Aborts the breached-password check.</param>
    /// <returns>The result.</returns>
    public static async ValueTask<RegistrationCheck> RunAsync(
        RegisterRequest? body, PasswordPolicy policy, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(policy);
        var username = AccountRules.NormalizeUsername(body?.Username) ?? "";
        var password = body?.Password ?? "";
        var fieldProblems = new List<ToyArtProblemItem>();
        AccountRules.CheckUsername(username, fieldProblems);
        // A valid username is also a valid display name, so only a given display name is checked.
        var displayName = body?.DisplayName is { } given ? AccountRules.CheckDisplayName(given, fieldProblems) : username;
        if (fieldProblems.Count > 0)
        {
            return new(username, password, displayName, ServerErrors.InvalidAccountField(), fieldProblems);
        }

        var passwordProblems = await policy.CheckAsync(password, username, cancellationToken).ConfigureAwait(false);
        return passwordProblems.Count > 0
            ? new(username, password, displayName, ServerErrors.WeakPassword(), passwordProblems)
            : new(username, password, displayName, null, []);
    }
}
