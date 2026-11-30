using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Accounts;

/// <summary>The engine's <see cref="IAccountDirectory"/>: reads <see cref="AccountRepository"/>.</summary>
internal sealed class AccountDirectory(AccountRepository accounts) : IAccountDirectory
{
    /// <inheritdoc/>
    public async ValueTask<AccountInfo?> FindAsync(string accountId, CancellationToken cancellationToken)
    {
        var account = await accounts.FindByIdAsync(accountId, cancellationToken).ConfigureAwait(false);
        return account is null ? null : AccountRules.ToInfo(account);
    }
}
