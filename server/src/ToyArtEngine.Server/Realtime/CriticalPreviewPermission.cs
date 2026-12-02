using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Accounts;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Realtime;

/// <summary>
/// Who may send <c>CriticalParams</c> (M12 contract §10.4): the <c>ProjectEditor</c> rules of M06
/// §9.6 evaluated for a connection's Account, read fresh for every request: an admin, a global
/// editor, a member of this server's Project with the role <c>editor</c>, or anyone while
/// Development editors are on (Development only).
/// </summary>
internal sealed class CriticalPreviewPermission(
    AccountRepository accounts, ProjectMemberRepository members, IOptions<ToyArtOptions> options, IHostEnvironment environment)
{
    /// <summary>True when <paramref name="accountId"/> may write the Project's documents.</summary>
    /// <param name="accountId">The connection's Account.</param>
    /// <param name="cancellationToken">Cancels the lookups.</param>
    /// <returns>Whether the Account may preview.</returns>
    public async Task<bool> MayPreviewAsync(string accountId, CancellationToken cancellationToken)
    {
        if (environment.IsDevelopment() && options.Value.Auth.DevelopmentEditors)
        {
            return true;
        }

        var account = await accounts.FindByIdAsync(accountId, cancellationToken).ConfigureAwait(false);
        if (account is null)
        {
            return false;
        }

        if (account.Roles.Contains(AccountRules.AdminRole) || account.Roles.Contains(AccountRules.EditorRole))
        {
            return true;
        }

        var role = await members.FindRoleAsync(options.Value.Project.Id, accountId, cancellationToken).ConfigureAwait(false);
        return role == "editor";
    }
}
