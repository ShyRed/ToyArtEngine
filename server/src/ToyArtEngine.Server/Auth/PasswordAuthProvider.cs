using System.Text.Json;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Accounts;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Auth;

/// <summary>The outcome of a password sign-in, with the lockout seconds <see cref="AuthProviderResult"/> cannot carry.</summary>
/// <param name="Result">The provider result.</param>
/// <param name="RetryAfterSeconds">Seconds until the lockout ends (TAE8602), or null.</param>
internal sealed record PasswordSignIn(AuthProviderResult Result, int? RetryAfterSeconds);

/// <summary>
/// The built-in "password" sign-in (§9.3): reads <c>{ "username", "password" }</c>, applies the login
/// throttle (§9.5) and answers TAE8601 for any wrong username or password. An unknown username
/// verifies against <see cref="PasswordHasher.DummyHash"/>, so both cases cost the same work.
/// </summary>
internal sealed class PasswordAuthProvider(
    AccountRepository accounts, LoginThrottle throttle, IOptions<ToyArtOptions> options, TimeProvider time) : IAuthProvider
{
    /// <summary>The provider name.</summary>
    public const string ProviderName = "password";

    /// <inheritdoc/>
    public string Name => ProviderName;

    /// <inheritdoc/>
    public async ValueTask<AuthProviderResult> SignInAsync(AuthProviderRequest request, CancellationToken cancellationToken) =>
        (await SignInWithDetailsAsync(request, cancellationToken).ConfigureAwait(false)).Result;

    /// <summary>Signs in and also reports the lockout seconds of a TAE8602 answer.</summary>
    /// <param name="request">The login body and context.</param>
    /// <param name="cancellationToken">Aborts the sign-in.</param>
    /// <returns>The result.</returns>
    public async ValueTask<PasswordSignIn> SignInWithDetailsAsync(AuthProviderRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        var username = AccountRules.NormalizeUsername(ReadString(request.Body, "username"));
        var password = ReadString(request.Body, "password") ?? "";
        var iterations = options.Value.Auth.PasswordIterations;
        var account = string.IsNullOrEmpty(username)
            ? null
            : await accounts.FindByUsernameAsync(username, cancellationToken).ConfigureAwait(false);
        if (account?.PasswordHash is not { } storedHash)
        {
            PasswordHasher.Verify(password, PasswordHasher.DummyHash, iterations);
            return Failed(ToyArtErrorCodes.InvalidCredentials);
        }

        var now = time.GetUtcNow();
        if (LoginThrottle.RetryAfterSeconds(account.LockedUntil, now) is { } retryAfter)
        {
            return new PasswordSignIn(AuthProviderResult.Failure(ToyArtErrorCodes.AccountLocked), retryAfter);
        }

        var verification = PasswordHasher.Verify(password, storedHash, iterations);
        if (!verification.Matches)
        {
            var failures = await accounts.IncrementFailedLoginsAsync(account.Id, cancellationToken).ConfigureAwait(false);
            if (throttle.LockedUntilAfterFailure(failures, now) is { } lockedUntil)
            {
                await accounts.SetLockedUntilAsync(account.Id, failures, lockedUntil, cancellationToken).ConfigureAwait(false);
            }
            return Failed(ToyArtErrorCodes.InvalidCredentials);
        }

        if (verification.NeedsRehash)
        {
            await accounts.UpdatePasswordHashAsync(account.Id, PasswordHasher.Hash(password, iterations), cancellationToken).ConfigureAwait(false);
        }

        return new PasswordSignIn(AuthProviderResult.Success(account.Id), null);
    }

    private static PasswordSignIn Failed(string code) => new(AuthProviderResult.Failure(code), null);

    private static string? ReadString(JsonElement body, string name) =>
        body.ValueKind == JsonValueKind.Object && body.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString()
            : null;
}
