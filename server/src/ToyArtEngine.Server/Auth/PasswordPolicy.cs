using System.Globalization;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.Auth;

/// <summary>
/// The password policy (§9.2): <c>Auth:PasswordMinLength</c> (10) to <see cref="MaxLength"/> UTF-16
/// code units, not equal to the username (case-insensitively) and not known from a breach when an
/// <see cref="IBreachedPasswordCheck"/> is registered. Every failing rule is one problem of TAE8603.
/// </summary>
internal sealed class PasswordPolicy(IOptions<ToyArtOptions> options, IServiceProvider services)
{
    /// <summary>The longest accepted password in UTF-16 code units.</summary>
    public const int MaxLength = 128;

    /// <summary>The problem path of every password rule.</summary>
    public const string Path = "password";

    /// <summary>Every rule the password breaks; empty when it is acceptable.</summary>
    /// <param name="password">The candidate password (null counts as empty).</param>
    /// <param name="username">The lower-case username it belongs to, or null.</param>
    /// <param name="cancellationToken">Aborts the breached-password check.</param>
    /// <returns>The problems, in rule order.</returns>
    public async ValueTask<IReadOnlyList<ToyArtProblemItem>> CheckAsync(
        string? password, string? username, CancellationToken cancellationToken)
    {
        var minLength = options.Value.Auth.PasswordMinLength;
        var problems = new List<ToyArtProblemItem>();
        password ??= "";
        if (password.Length < minLength)
        {
            problems.Add(new(Path, string.Create(CultureInfo.InvariantCulture, $"must have at least {minLength} characters")));
        }

        if (password.Length > MaxLength)
        {
            problems.Add(new(Path, string.Create(CultureInfo.InvariantCulture, $"must have at most {MaxLength} characters")));
        }

        if (username is not null && string.Equals(password, username, StringComparison.OrdinalIgnoreCase))
        {
            problems.Add(new(Path, "must not equal the username"));
        }

        var breached = services.GetService<IBreachedPasswordCheck>();
        if (password.Length > 0 && breached is not null &&
            await breached.IsBreachedAsync(password, cancellationToken).ConfigureAwait(false))
        {
            problems.Add(new(Path, "is known from a data breach"));
        }

        return problems;
    }
}
