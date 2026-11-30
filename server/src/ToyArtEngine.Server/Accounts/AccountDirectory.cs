using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Accounts;

/// <summary>The engine's <see cref="IAccountDirectory"/>: reads <see cref="AccountRepository"/>.</summary>
internal sealed class AccountDirectory(AccountRepository accounts) : IAccountDirectory
{
    /// <inheritdoc/>
    public async ValueTask<AccountInfo?> FindAsync(string accountId, CancellationToken cancellationToken)
    {
        var account = await accounts.FindByIdAsync(accountId, cancellationToken).ConfigureAwait(false);
        return account is null
            ? null
            : new AccountInfo(
                account.Id,
                account.DisplayName,
                account.Username,
                account.Username is null,
                account.Roles,
                account.CreatedAt,
                account.LastSeenAt);
    }
}
