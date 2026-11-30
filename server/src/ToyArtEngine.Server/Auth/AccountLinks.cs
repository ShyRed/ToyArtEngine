using ToyArtEngine.Server.Accounts;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Auth;

/// <summary>
/// The engine's <see cref="IAccountLinks"/>: finds the Account linked to an external identity in
/// <c>external_logins</c>, or creates a registered Account without password and the link in one
/// transaction.
/// </summary>
internal sealed class AccountLinks(AccountRepository accounts, ToyArtMetrics metrics, TimeProvider time) : IAccountLinks
{
    /// <inheritdoc/>
    public async ValueTask<string> FindOrCreateAsync(
        string provider, string externalId, string displayName, CancellationToken cancellationToken)
    {
        ArgumentException.ThrowIfNullOrEmpty(provider);
        ArgumentException.ThrowIfNullOrEmpty(externalId);
        var existing = await accounts.FindExternalLoginAsync(provider, externalId, cancellationToken).ConfigureAwait(false);
        if (existing is not null)
        {
            return existing;
        }

        var problems = new List<Hosting.ToyArtProblemItem>();
        var name = AccountRules.CheckDisplayName(displayName, problems);
        if (problems.Count > 0)
        {
            name = AccountRules.NewGuestName();
        }

        // A registered Account needs a username (a NULL username marks a guest, §8.3); external
        // Accounts get a generated one, e.g. "oauth-x.3f9a0c1d", that no password can sign in with.
        var now = time.GetUtcNow();
        var username = AccountRules.NewExternalUsername(provider);
        var account = new AccountRecord(AccountRules.NewAccountId(), username, name, null, [AccountRules.PlayerRole], now, now);
        var id = await accounts.FindOrCreateExternalAsync(provider, externalId, account, cancellationToken).ConfigureAwait(false);
        if (id == account.Id)
        {
            metrics.RecordAccountCreated(AuthMetrics.Registered);
        }

        return id;
    }
}
